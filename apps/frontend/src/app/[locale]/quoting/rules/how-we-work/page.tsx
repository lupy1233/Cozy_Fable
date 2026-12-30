'use client';

import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Suspense } from 'react';
import { SkeletonPage } from '@/components/ui/skeleton';
import { SettingsPage } from '../../_components/settings-shell';
import { HowWeWork } from './_components/how-we-work';
import { readPlace } from './_components/use-place';

// docs/23 §11 — „Cum lucreaza firma”: intrebarile dupa care se fac listele, programele si fisele de productie
export default function HowWeWorkPage() {
  return (
    <Suspense fallback={<SkeletonPage variant="list" />}>
      <HowWeWorkScreen />
    </Suspense>
  );
}

function HowWeWorkScreen() {
  const t = useTranslations('Quoting.howWeWork');
  /* pe o intrebare antetul ramane scurt: pe telefon intrebarea se vede fara derulare */
  const inQuestion = readPlace(useSearchParams()).view === 'question';
  return (
    <SettingsPage section="rules" title={t('title')} subtitle={(canEdit) => (inQuestion ? '' : t(canEdit ? 'subtitle' : 'subtitleRead'))} back={{ href: '/quoting/rules?tab=production', label: t('allSizes') }}>
      {(ctx) => <HowWeWork {...ctx} />}
    </SettingsPage>
  );
}
