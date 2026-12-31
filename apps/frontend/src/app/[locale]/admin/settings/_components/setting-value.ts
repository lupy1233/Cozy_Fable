'use client';

import type { AdminPlan } from '@/hooks/use-admin';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { planDisplayName } from '@/lib/plan-label';
import { settingDef } from './setting-catalog';
import { useSettingText } from './settings-drafts';

// Cum se arata valoarea unei setari in consola: numerele in scrierea limbii (5,3496 · 1.000), cu
// unitatea lor; comutatoarele si optiunile in cuvinte. Doar pentru afisare: campurile de editare
// tin valoarea exact cum e in baza.
export function useSettingValue(plans?: AdminPlan[]) {
  const t = useTranslations('Admin.settings');
  const text = useSettingText();
  const format = useFormatter();
  const locale = useLocale();

  const number = (raw: string) => {
    const n = Number(raw);
    return raw.trim() !== '' && Number.isFinite(n) ? format.number(n, { maximumFractionDigits: 6 }) : raw;
  };
  const shown = (key: string, value: string): string => {
    const spec = settingDef(key)?.spec;
    if (!spec || value.trim() === '') return text.shown(value);
    switch (spec.kind) {
      case 'int':
      case 'decimal':
        return text.amount(value, number(value), spec.unit);
      case 'bool':
        return text.onOff(value === 'true');
      case 'enum':
        return text.option(key, value);
      case 'plan': {
        const plan = plans?.find((p) => p.code === value);
        return plan ? planDisplayName(plan, locale) : value;
      }
      default:
        return value;
    }
  };
  // eticheta scurta pentru carduri (tabloul de bord, prima pagina din Setari)
  const short = (key: string) => (t.has(`short.${key}`) ? t(`short.${key}`) : text.label(key));
  // varianta scurta a optiunii, unde textul intreg e o fraza
  const shortShown = (key: string, value: string) => (t.has(`shortValue.${key}.${value}`) ? t(`shortValue.${key}.${value}`) : shown(key, value));
  return { text, number, shown, short, shortShown };
}
