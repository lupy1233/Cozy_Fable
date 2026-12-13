'use client';

import { useTranslations } from 'next-intl';
import { TemplatesSettings } from '../_components/templates-settings';
import { SettingsPage } from '../_components/settings-shell';

// OR-4 2c — pagina templates a firmei (docs/20 OR-4, livrabilul 5)
export default function QuotingTemplatesPage() {
  const t = useTranslations('Quoting.templatesPage');
  return (
    <SettingsPage section="templates" title={t('title')} subtitle={t('subtitle')}>
      {(ctx) => <TemplatesSettings {...ctx} />}
    </SettingsPage>
  );
}
