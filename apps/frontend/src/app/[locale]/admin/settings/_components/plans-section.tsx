'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { PLAN_CODE_RE } from '@marketplace/shared';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { toast } from '@/components/ui/toaster';
import { useCreatePlan } from '@/hooks/use-admin';
import { ApiError } from '@/lib/api';
import { BigSwitch } from './setting-controls';
import { useSettingText } from './settings-drafts';

const GRID = 'grid gap-x-4 gap-y-3 grid-cols-[repeat(auto-fit,minmax(min(190px,100%),1fr))]';

// Planurile existente se editeaza in tabelul comparativ (plans-table.tsx, 2026-12-18); aici sta doar „Plan nou”.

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
  const empty = { code: '', nameRo: '', nameEn: '', price: 0, credits: 0, access: false, quoting: false, aiReads: false, aiLimit: 0, chat3d: false, chat3dLimit: 0, portfolio: false, brandedForm: false };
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
  const number = (key: 'price' | 'credits' | 'aiLimit' | 'chat3dLimit', label: string, unit: string) => (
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
        <Button variant="walnut" type="button" size="lg" className="h-11" onClick={submit} disabled={!codeValid || create.isPending}>
          {t('settings.newPlan.submit')}
        </Button>
      </div>
    </div>
  );
}
