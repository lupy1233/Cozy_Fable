'use client';

import { useLocale, useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import { type AdminPlan } from '@/hooks/use-admin';
import { planDisplayName } from '@/lib/plan-label';
import { cn } from '@/lib/utils';
import { BigSwitch, ValueBox } from './setting-controls';
import { FIELD, boolValue, textValue, useSettingText, useSettingsDraft, type PlanProp } from './settings-drafts';

// Planurile unul langa altul (design 2026-12-18): un rand pe ce primeste firma, o coloana pe plan.
// Aceleasi campuri de lucru ca inainte (FIELD.plan), deci salvarea, verificarea si bara de jos nu se schimba.
// Oricate planuri: tabelul se deruleaza pe orizontala cand nu incape.
type TextProp = 'nameRo' | 'nameEn' | 'priceRon' | 'includedCredits' | 'aiLimit' | 'chat3dLimit';
type ToggleProp = 'access' | 'isActive' | 'quoting' | 'aiReads' | 'chat3d' | 'portfolio' | 'brandedForm';

function serverText(plan: AdminPlan, prop: TextProp): string {
  switch (prop) {
    case 'nameRo':
      return plan.nameRo ?? '';
    case 'nameEn':
      return plan.nameEn ?? '';
    case 'priceRon':
      return String(plan.priceRon);
    case 'includedCredits':
      return String(plan.includedCredits);
    case 'aiLimit':
      return String(plan.features.AI_SKETCH_READS.limit ?? 0);
    case 'chat3dLimit':
      return String(plan.features.AI_3D_CHAT.limit ?? 0);
  }
}

function serverToggle(plan: AdminPlan, prop: ToggleProp): boolean {
  switch (prop) {
    case 'access':
      return plan.features.MARKETPLACE_ACCESS.enabled;
    case 'isActive':
      return plan.isActive;
    case 'quoting':
      return plan.features.QUOTING_TOOL.enabled;
    case 'aiReads':
      return plan.features.AI_SKETCH_READS.enabled;
    case 'chat3d':
      return plan.features.AI_3D_CHAT.enabled;
    case 'portfolio':
      return plan.features.PORTFOLIO_INSPIRATION.enabled;
    case 'brandedForm':
      return plan.features.BRANDED_REQUEST_FORM.enabled;
  }
}

// Randurile tabelului: [cheia textului, tipul, campul (campurile)]
type Row =
  | { kind: 'text'; label: string; hint?: string; prop: TextProp; unit?: string; text?: boolean }
  | { kind: 'toggle'; label: string; hint?: string; prop: ToggleProp }
  | { kind: 'metered'; label: string; hint?: string; toggle: ToggleProp; limit: TextProp };

export function PlansTable({ plans }: { plans: AdminPlan[] }) {
  const t = useTranslations('Admin.settings');
  const locale = useLocale();
  const text = useSettingText();
  const { drafts, setField, problems, failures, busy } = useSettingsDraft();

  const rows: Row[] = [
    { kind: 'text', label: t('fields.nameRo'), prop: 'nameRo', text: true },
    { kind: 'text', label: t('fields.nameEn'), prop: 'nameEn', text: true },
    { kind: 'text', label: t('fields.planPrice'), hint: t('fields.planPriceHint'), prop: 'priceRon', unit: text.unit('ron') },
    { kind: 'text', label: t('fields.planCredits'), prop: 'includedCredits', unit: text.unit('credits') },
    { kind: 'toggle', label: t('fields.marketplaceAccess'), prop: 'access' },
    { kind: 'toggle', label: t('fields.quotingTool'), prop: 'quoting' },
    { kind: 'metered', label: t('fields.aiSketchReads'), hint: t('fields.aiSketchReadsHint'), toggle: 'aiReads', limit: 'aiLimit' },
    { kind: 'metered', label: t('fields.ai3dChat'), hint: t('fields.ai3dChatHint'), toggle: 'chat3d', limit: 'chat3dLimit' },
    { kind: 'toggle', label: t('fields.portfolioInspiration'), prop: 'portfolio' },
    { kind: 'toggle', label: t('fields.brandedRequestForm'), prop: 'brandedForm' },
    { kind: 'toggle', label: t('fields.active'), prop: 'isActive' },
  ];

  const box = (plan: AdminPlan, prop: TextProp, label: string, opts: { unit?: string; text?: boolean }) => {
    const field = FIELD.plan(plan.id, prop as PlanProp);
    const server = serverText(plan, prop);
    const raw = textValue(drafts, field, server);
    const changed = (opts.text ? raw : raw.trim()) !== server;
    const problem = problems[field];
    return (
      <div className="flex flex-col gap-1">
        <ValueBox
          value={raw}
          onChange={(v) => setField(field, v, server)}
          unit={opts.unit}
          changed={changed}
          invalid={!!problem}
          disabled={busy}
          maxLength={opts.text ? 60 : undefined}
          inputMode={opts.text ? 'text' : 'numeric'}
          variant={opts.text ? 'fill' : 'fillNumber'}
          ariaLabel={`${label} · ${planDisplayName(plan, locale)}`}
        />
        {problem ? (
          <span className="text-xs text-crimson">{problem}</span>
        ) : (
          changed && <span className="text-xs text-amber">{t('was', { value: text.shown(server) })}</span>
        )}
      </div>
    );
  };

  const toggle = (plan: AdminPlan, prop: ToggleProp, label: string) => {
    const saved = serverToggle(plan, prop);
    const checked = boolValue(drafts, FIELD.plan(plan.id, prop as PlanProp), saved);
    return (
      <div className="flex items-center gap-2">
        <BigSwitch
          checked={checked}
          onChange={(v) => setField(FIELD.plan(plan.id, prop as PlanProp), v, saved)}
          label={`${label} · ${planDisplayName(plan, locale)}`}
          disabled={busy}
        />
        <span className={cn('text-sm', checked !== saved ? 'font-medium text-amber' : 'text-muted-foreground')}>
          {text.onOff(checked)}
        </span>
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-3 py-4">
      <p className="text-ui text-muted-foreground">{t('plansTable.caption')}</p>
      {plans.map((p) =>
        failures[`plan.${p.id}`] ? (
          <p key={p.id} role="alert" className="text-xs text-crimson">
            {planDisplayName(p, locale)}: {failures[`plan.${p.id}`]}
          </p>
        ) : null,
      )}
      <div className="overflow-x-auto rounded-lg border border-border">
        <table
          className="w-full table-fixed border-separate border-spacing-0 text-sm"
          style={{ minWidth: `${11 + plans.length * 8.5}rem` }}
        >
          <colgroup>
            <col className="w-44" />
            {plans.map((p) => (
              <col key={p.id} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th scope="col" className="sticky left-0 z-10 border-b border-border bg-surface-2 px-3 py-3 text-left text-meta font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                {t('plansTable.feature')}
              </th>
              {plans.map((p) => (
                <th key={p.id} scope="col" className="border-b border-border bg-surface-2 px-3 py-3 text-left align-bottom">
                  <span className="flex flex-col gap-1">
                    <span className="font-serif text-xl font-normal leading-tight">{planDisplayName(p, locale)}</span>
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-meta font-normal text-muted-foreground">{p.code}</span>
                      {p.isFree && <Badge tone="sage">{t('freeBadge')}</Badge>}
                      {!p.isActive && <Badge tone="muted">{t('inactiveBadge')}</Badge>}
                    </span>
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.kind === 'metered' ? row.toggle : row.prop}>
                <th scope="row" className="sticky left-0 z-10 border-b border-border bg-surface px-3 py-3 text-left align-top font-medium">
                  {row.label}
                  {row.hint && <span className="mt-0.5 block text-xs font-normal text-muted-foreground">{row.hint}</span>}
                </th>
                {plans.map((p) => (
                  <td key={p.id} className="border-b border-border px-3 py-3 align-top">
                    {row.kind === 'text' && box(p, row.prop, row.label, { unit: row.unit, text: row.text })}
                    {row.kind === 'toggle' && toggle(p, row.prop, row.label)}
                    {row.kind === 'metered' && (
                      <div className="flex flex-col gap-2">
                        {toggle(p, row.toggle, row.label)}
                        {box(p, row.limit, `${row.label} · ${t('plansTable.limit')}`, { unit: t('fields.perMonth') })}
                      </div>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">{t('fields.platinumPerksHint')}</p>
      <p className="text-xs text-muted-foreground">{t('freeHint')}</p>
    </div>
  );
}
