'use client';

import { ArrowRight } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { figureClass } from '@/components/ui/action-card';
import { cn } from '@/lib/utils';
import { useSettings } from '@/hooks/use-admin';
import { settingDef } from '../settings/_components/setting-catalog';
import { useSettingText } from '../settings/_components/settings-drafts';
import { settingAnchor } from '../settings/_components/settings-themes';

// Tabloul de bord (design 2026-12-18): cateva reguli de acum, la vedere, fiecare cu link la randul ei
// din Setari. Doar citire; cheile care lipsesc din baza se sar. Cursul arata si data BNR.
const KEYS = ['eur_ron_rate', 'vat_rate', 'credit_value_ron', 'max_claims_per_request', 'trial_duration_days', 'quote_validity_default_days'] as const;

export function RulesInForce() {
  const t = useTranslations('Admin.home');
  const text = useSettingText();
  const format = useFormatter();
  const settings = useSettings();
  if (!settings.data) return null;

  const byKey = new Map(settings.data.map((s) => [s.key, s.value]));
  const rateDate = byKey.get('eur_ron_rate_date') ?? '';
  const rows = KEYS.filter((k) => byKey.has(k)).map((key) => {
    const value = byKey.get(key) ?? '';
    const spec = settingDef(key)?.spec;
    const unit = spec && (spec.kind === 'int' || spec.kind === 'decimal') ? ` ${text.unit(spec.unit)}` : '';
    let hint: string | null = null;
    if (key === 'eur_ron_rate') {
      hint = /^\d{4}-\d{2}-\d{2}$/.test(rateDate)
        ? t('rateHint', { date: format.dateTime(new Date(`${rateDate}T12:00:00`), { day: 'numeric', month: 'long' }) })
        : t('rateManual');
    }
    return { key, label: text.label(key), value: value.trim() === '' ? text.shown(value) : `${value}${unit}`, hint };
  });
  if (rows.length === 0) return null;

  return (
    <section aria-labelledby="admin-rules-title" className="flex flex-col gap-3.5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="admin-rules-title" className="heading-section">
          {t('rulesTitle')}
        </h2>
        <Link href="/admin/settings" className="inline-flex items-center gap-1.5 text-sm font-semibold text-walnut hover:text-walnut-deep">
          {t('rulesAll')}
          <ArrowRight aria-hidden className="size-4" />
        </Link>
      </div>
      <ul className="grid grid-cols-1 gap-px sm:grid-cols-2 xl:grid-cols-3 overflow-hidden rounded-xl border border-border bg-border">
        {rows.map((r) => (
          <li key={r.key} className="bg-surface">
            <Link href={`/admin/settings#${settingAnchor(r.key)}`} className="flex h-full flex-col gap-1 px-5 py-4 hover:bg-surface-2">
              <span className="text-ui text-muted-foreground">{r.label}</span>
              <span className={cn(figureClass, 'text-2xl leading-tight')}>{r.value}</span>
              {r.hint && <span className="text-xs text-muted-foreground">{r.hint}</span>}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
