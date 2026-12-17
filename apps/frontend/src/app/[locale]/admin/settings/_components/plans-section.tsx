'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { PLAN_CODE_RE } from '@marketplace/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { toast } from '@/components/ui/toaster';
import { type AdminPlan, useCreatePlan } from '@/hooks/use-admin';
import { ApiError } from '@/lib/api';
import { planDisplayName } from '@/lib/plan-label';
import { cn } from '@/lib/utils';
import { BigSwitch, ValueBox } from './setting-controls';
import { FIELD, boolValue, textValue, useSettingText, useSettingsDraft, type PlanProp } from './settings-drafts';

const GRID = 'grid gap-x-4 gap-y-3 grid-cols-[repeat(auto-fit,minmax(min(190px,100%),1fr))]';

// E-admin-platform-58: planul ca date — nume RO/EN, pret >= 0 (0 = gratuit, nu se cumpara online),
// acces la marketplace (functia MARKETPLACE_ACCESS), activ. Codul e identitatea (nu se schimba).
// OR-3: Ofertare rapida (QUOTING_TOOL) si citirile AI de schite (AI_SKETCH_READS, cu limita lunara obligatorie).
// PL-1 (D-OR-30): chatul AI pe 3D (AI_3D_CHAT, limita lunara separata) si avantajele Platinum (portofoliul in Caietul
// de idei, formularul cu brandul firmei; doar cheile, functiile vin in PL-3).
export function PlanCard({ plan }: { plan: AdminPlan }) {
  const t = useTranslations('Admin.settings');
  const locale = useLocale();
  const text = useSettingText();
  const { drafts, setField, problems, failures, busy } = useSettingsDraft();
  const f = (prop: PlanProp) => FIELD.plan(plan.id, prop);

  const server = {
    nameRo: plan.nameRo ?? '',
    nameEn: plan.nameEn ?? '',
    priceRon: String(plan.priceRon),
    includedCredits: String(plan.includedCredits),
    gating: String(plan.marketplaceGatingDelayMin),
    aiLimit: String(plan.features.AI_SKETCH_READS.limit ?? 0),
    chat3dLimit: String(plan.features.AI_3D_CHAT.limit ?? 0),
  };
  const value = (prop: keyof typeof server) => textValue(drafts, f(prop), server[prop]);
  const access = boolValue(drafts, f('access'), plan.features.MARKETPLACE_ACCESS.enabled);
  const active = boolValue(drafts, f('isActive'), plan.isActive);
  const quoting = boolValue(drafts, f('quoting'), plan.features.QUOTING_TOOL.enabled);
  const aiReads = boolValue(drafts, f('aiReads'), plan.features.AI_SKETCH_READS.enabled);
  const chat3d = boolValue(drafts, f('chat3d'), plan.features.AI_3D_CHAT.enabled);
  const portfolio = boolValue(drafts, f('portfolio'), plan.features.PORTFOLIO_INSPIRATION.enabled);
  const brandedForm = boolValue(drafts, f('brandedForm'), plan.features.BRANDED_REQUEST_FORM.enabled);
  const failure = failures[`plan.${plan.id}`];

  // camp text / numeric; valoarea salvata apare dedesubt cat timp campul e modificat
  const box = (prop: keyof typeof server, label: string, opts: { unit?: string; text?: boolean; hint?: string } = {}) => {
    const raw = value(prop);
    const changed = (opts.text ? raw : raw.trim()) !== server[prop];
    return (
      <Field
        label={label}
        error={problems[f(prop)]}
        hint={changed ? t('was', { value: text.shown(server[prop]) }) : opts.hint}
      >
        <ValueBox
          value={raw}
          onChange={(v) => setField(f(prop), v, server[prop])}
          unit={opts.unit}
          changed={changed}
          invalid={!!problems[f(prop)]}
          disabled={busy}
          maxLength={opts.text ? 60 : undefined}
          inputMode={opts.text ? 'text' : 'numeric'}
          variant={opts.text ? 'fill' : 'fillNumber'}
        />
      </Field>
    );
  };

  const toggle = (prop: 'access' | 'isActive' | 'quoting' | 'aiReads' | 'chat3d' | 'portfolio' | 'brandedForm', label: string, checked: boolean, saved: boolean) => (
    <div className="flex items-center gap-2.5">
      <BigSwitch checked={checked} onChange={(v) => setField(f(prop), v, saved)} label={label} disabled={busy} />
      <span className={cn('text-sm', checked !== saved && 'font-medium text-amber')}>{label}</span>
    </div>
  );

  return (
    <div className="flex flex-col gap-4 border-b border-background py-5 last:border-b-0">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{planDisplayName(plan, locale)}</span>
        {(plan.nameRo || plan.nameEn) && <span className="font-mono text-meta text-muted-foreground">{plan.code}</span>}
        {plan.isFree && <Badge tone="sage">{t('freeBadge')}</Badge>}
        {!plan.isActive && <Badge tone="muted">{t('inactiveBadge')}</Badge>}
      </div>
      {failure && (
        <p role="alert" className="text-xs text-crimson">
          {failure}
        </p>
      )}
      <div className={GRID}>
        {box('nameRo', t('fields.nameRo'), { text: true })}
        {box('nameEn', t('fields.nameEn'), { text: true })}
        {box('priceRon', t('fields.planPrice'), { unit: text.unit('ron'), hint: t('fields.planPriceHint') })}
        {box('includedCredits', t('fields.planCredits'), { unit: text.unit('credits') })}
        {box('gating', t('fields.planGating'), { unit: text.unit('minutes'), hint: t('fields.planGatingHint') })}
      </div>
      <div className="flex flex-wrap gap-x-8 gap-y-3">
        {toggle('access', t('fields.marketplaceAccess'), access, plan.features.MARKETPLACE_ACCESS.enabled)}
        {toggle('isActive', t('fields.active'), active, plan.isActive)}
      </div>
      <div className={GRID}>
        <div className="flex flex-col gap-3">
          {toggle('quoting', t('fields.quotingTool'), quoting, plan.features.QUOTING_TOOL.enabled)}
          {toggle('aiReads', t('fields.aiSketchReads'), aiReads, plan.features.AI_SKETCH_READS.enabled)}
          {toggle('chat3d', t('fields.ai3dChat'), chat3d, plan.features.AI_3D_CHAT.enabled)}
        </div>
        {box('aiLimit', t('fields.aiSketchReadsLimit'), { unit: t('fields.perMonth'), hint: t('fields.aiSketchReadsHint') })}
        {box('chat3dLimit', t('fields.ai3dChatLimit'), { unit: t('fields.perMonth'), hint: t('fields.ai3dChatHint') })}
      </div>
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-x-8 gap-y-3">
          {toggle('portfolio', t('fields.portfolioInspiration'), portfolio, plan.features.PORTFOLIO_INSPIRATION.enabled)}
          {toggle('brandedForm', t('fields.brandedRequestForm'), brandedForm, plan.features.BRANDED_REQUEST_FORM.enabled)}
        </div>
        <p className="text-xs text-muted-foreground">{t('fields.platinumPerksHint')}</p>
      </div>
      {value('priceRon').trim() === '0' && <p className="text-xs text-muted-foreground">{t('freeHint')}</p>}
    </div>
  );
}

// PL-1: comutatoarele cheilor (fara accesul la marketplace, care sta separat), in ordinea registrului
const NEW_PLAN_TOGGLES = [
  ['quoting', 'settings.fields.quotingTool'],
  ['aiReads', 'settings.fields.aiSketchReads'],
  ['chat3d', 'settings.fields.ai3dChat'],
  ['portfolio', 'settings.fields.portfolioInspiration'],
  ['brandedForm', 'settings.fields.brandedRequestForm'],
] as const;

// E-admin-platform-58: plan nou. Accesul la marketplace e o alegere explicita (implicit oprit).
// Crearea e o actiune de sine statatoare (nu intra in „modificari nesalvate”).
export function NewPlanForm() {
  const t = useTranslations('Admin');
  const text = useSettingText();
  const create = useCreatePlan();
  const empty = { code: '', nameRo: '', nameEn: '', price: 0, credits: 0, gating: 60, access: false, quoting: false, aiReads: false, aiLimit: 0, chat3d: false, chat3dLimit: 0, portfolio: false, brandedForm: false };
  const [v, setV] = useState(empty);
  const codeValid = PLAN_CODE_RE.test(v.code);
  const submit = () => {
    if (!codeValid) return;
    create.mutate(
      {
        code: v.code,
        nameRo: v.nameRo.trim() || undefined,
        nameEn: v.nameEn.trim() || undefined,
        priceRon: v.price,
        includedCredits: v.credits,
        marketplaceGatingDelayMin: v.gating,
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
          toast.success(t('settings.newPlan.created'));
          setV(empty);
        },
        onError: (err) => {
          const code = err instanceof ApiError ? err.code : 'INTERNAL_ERROR';
          toast.error(t.has(`apiErrors.${code}`) ? t(`apiErrors.${code}`) : t('settings.saveError'));
        },
      },
    );
  };
  const number = (key: 'price' | 'credits' | 'gating' | 'aiLimit' | 'chat3dLimit', label: string, unit: string) => (
    <Field label={`${label} (${unit})`}>
      <Input
        type="number"
        min={0}
        value={v[key]}
        onChange={(e) => setV({ ...v, [key]: Number(e.target.value) })}
        className="h-11 text-right font-mono"
      />
    </Field>
  );
  return (
    <div className="mb-3 mt-4 flex flex-col gap-4 rounded-lg border border-dashed border-muted-2 bg-surface-2 p-4">
      <h3 className="heading-card">{t('settings.newPlan.title')}</h3>
      <div className={GRID}>
        <Field label={t('settings.fields.code')} hint={t('settings.fields.codeHint')}>
          <Input
            value={v.code}
            maxLength={32}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={v.code !== '' && !codeValid}
            onChange={(e) => setV({ ...v, code: e.target.value.toUpperCase() })}
            className="h-11 font-mono"
          />
        </Field>
        <Field label={t('settings.fields.nameRo')}>
          <Input value={v.nameRo} maxLength={60} onChange={(e) => setV({ ...v, nameRo: e.target.value })} className="h-11" />
        </Field>
        <Field label={t('settings.fields.nameEn')}>
          <Input value={v.nameEn} maxLength={60} onChange={(e) => setV({ ...v, nameEn: e.target.value })} className="h-11" />
        </Field>
        {number('price', t('settings.fields.planPrice'), text.unit('ron'))}
        {number('credits', t('settings.fields.planCredits'), text.unit('credits'))}
        {number('gating', t('settings.fields.planGating'), text.unit('minutes'))}
        {number('aiLimit', t('settings.fields.aiSketchReadsLimit'), t('settings.fields.perMonth'))}
        {number('chat3dLimit', t('settings.fields.ai3dChatLimit'), t('settings.fields.perMonth'))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="flex items-center gap-2.5">
          <BigSwitch
            checked={v.access}
            onChange={(access) => setV({ ...v, access })}
            label={t('settings.fields.marketplaceAccess')}
          />
          <span className="text-sm">{t('settings.fields.marketplaceAccess')}</span>
        </div>
        {NEW_PLAN_TOGGLES.map(([k, labelKey]) => (
          <div key={k} className="flex items-center gap-2.5">
            <BigSwitch checked={v[k]} onChange={(on) => setV({ ...v, [k]: on })} label={t(labelKey)} />
            <span className="text-sm">{t(labelKey)}</span>
          </div>
        ))}
        <Button type="button" size="lg" className="h-11" onClick={submit} disabled={!codeValid || create.isPending}>
          {t('settings.newPlan.submit')}
        </Button>
      </div>
    </div>
  );
}
