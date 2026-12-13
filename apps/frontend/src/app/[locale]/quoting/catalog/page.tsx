'use client';

import { useTranslations } from 'next-intl';
import { CatalogSettings } from '../_components/catalog-settings';
import { SettingsPage } from '../_components/settings-shell';

// OR-4 2c — pagina catalog a firmei (docs/20 OR-4, livrabilul 5)
export default function QuotingCatalogPage() {
  const t = useTranslations('Quoting.catalogPage');
  return (
    <SettingsPage section="catalog" title={t('title')} subtitle={t('subtitle')}>
      {(ctx) => <CatalogSettings {...ctx} />}
    </SettingsPage>
  );
}
