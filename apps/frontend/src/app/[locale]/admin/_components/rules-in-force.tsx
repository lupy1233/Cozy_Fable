'use client';

import { ArrowRight, Building2, ChevronRight, Coins, Euro, Percent, Timer, type LucideIcon } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { useSettings } from '@/hooks/use-admin';
import { Card, Head, LoadFailed } from '../_ui';
import { useSettingValue } from '../settings/_components/setting-value';
import { settingAnchor } from '../settings/_components/settings-themes';
import { CalendarDays } from '../_ui/icons';

// Tabloul de bord: cateva reguli de acum, la vedere, fiecare cu legatura la randul ei din Setari.
// Doar citire; cheile care lipsesc din baza se sar. Cursul arata si data BNR.
const RULES: readonly (readonly [string, LucideIcon])[] = [
  ['eur_ron_rate', Euro],
  ['vat_rate', Percent],
  ['credit_value_ron', Coins],
  ['max_claims_per_request', Building2],
  ['trial_duration_days', Timer],
  ['quote_validity_default_days', CalendarDays],
];

export function RulesInForce() {
  const t = useTranslations('Admin.desk');
  const { short, shown } = useSettingValue();
  const format = useFormatter();
  const settings = useSettings();
  const byKey = new Map((settings.data ?? []).map((s) => [s.key, s.value]));
  const rateDate = byKey.get('eur_ron_rate_date') ?? '';
  const rateNote = /^\d{4}-\d{2}-\d{2}$/.test(rateDate)
    ? t('rateFromBnr', { date: format.dateTime(new Date(`${rateDate}T12:00:00`), { day: 'numeric', month: 'short' }) })
    : t('rateManual');

  return (
    <Card className="adm-rules" aria-labelledby="admin-rules-title">
      <Head id="admin-rules-title" title={t('rules')}>
        <Link href="/admin/settings" className="adm-link">
          {t('allSettings')} <ArrowRight size={16} />
        </Link>
      </Head>
      {settings.isError && <LoadFailed onRetry={() => void settings.refetch()} />}
      {RULES.filter(([key]) => byKey.has(key)).map(([key, Icon]) => (
        <Link key={key} href={`/admin/settings#${settingAnchor(key)}`} className="adm-row">
          <Icon size={18} />
          <div className="adm-grow">
            {short(key)}
            {key === 'eur_ron_rate' && <small>{rateNote}</small>}
          </div>
          <b>{shown(key, byKey.get(key) ?? '')}</b>
          <span className="adm-arrow">
            <ChevronRight size={18} />
          </span>
        </Link>
      ))}
    </Card>
  );
}
