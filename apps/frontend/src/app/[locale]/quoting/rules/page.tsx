'use client';

import { useTranslations } from 'next-intl';
import { RulesSettings } from '../_components/rules-settings';
import { SettingsPage } from '../_components/settings-shell';

// OR-4 2c — pagina rules a firmei (docs/20 OR-4, livrabilul 5)
export default function QuotingRulesPage() {
  const t = useTranslations('Quoting.rulesPage');
  return (
    <SettingsPage section="rules" title={t('title')} subtitle={t('subtitle')}>
      {(ctx) => <RulesSettings {...ctx} />}
    </SettingsPage>
  );
}
