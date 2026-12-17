'use client';

import { useTranslations } from 'next-intl';
import { OnboardingWizard } from '../_components/onboarding';
import { SettingsPage } from '../_components/settings-shell';

// OR-4 2d — asistentul de pornire (docs/20 OR-4, livrabilul 6)
export default function QuotingOnboardingPage() {
  const t = useTranslations('QuotingOnboarding');
  return (
    <SettingsPage section="onboarding" title={t('title')} subtitle={t('subtitle')}>
      {(ctx) => <OnboardingWizard {...ctx} />}
    </SettingsPage>
  );
}
