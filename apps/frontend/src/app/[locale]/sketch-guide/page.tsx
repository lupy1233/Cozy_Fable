'use client';

import { Check } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { RenderPicture, SafeRender } from '@/components/media/render-picture';
import { RoomCover } from '@/components/media/room-cover';
import { PageHeader } from '@/components/ui/page-header';
import { useSessionRole } from '@/hooks/use-auth';
import { cn } from '@/lib/utils';
import { CtaBand } from '../_components/cta-band';
import { PublicShell } from '../_components/public-shell';
import { PlanSheet } from './_components/plan-sheet';

const StepNumber = ({ n, className }: { n: number; className: string }) => (
  <span aria-hidden className={cn('grid size-9 shrink-0 place-items-center rounded-full bg-walnut-soft font-serif text-lg text-walnut', className)}>
    {n}
  </span>
);

// Ghidul „cum faci o schita”: o foaie de matematica pe care planul unei bucatarii se deseneaza singur, apoi patru pasi,
// fiecare cu imaginea lui: ruleta, foaia cu masuri, semnele, poza cu telefonul (aceeasi camera ca pe foaia mare). La capat,
// bucataria pe jumatate schita, pe jumatate gata.
const STEPS = [
  { key: 'measure', picture: 'guide-measure' },
  { key: 'draw', picture: 'guide-plan' },
  { key: 'mark', picture: 'guide-marks' },
  { key: 'photo', picture: 'guide-photo' },
] as const;

// semnele de pe foaie, desenate la fel ca in plan
const SIGN = 'grid h-6 w-9 shrink-0 place-items-center';
const LEGEND: readonly { key: 'legendWall' | 'legendSocket' | 'legendFurniture' | 'legendDimensions'; sign: ReactNode }[] = [
  { key: 'legendWall', sign: <span className="h-[3px] w-9 rounded-full bg-foreground" /> },
  {
    key: 'legendSocket',
    sign: (
      <svg viewBox="0 0 36 24" fill="none" className="h-6 w-9 stroke-foreground" strokeWidth="2" strokeLinecap="round">
        <path d="M2 9H17M2 15H17M25 7L35 17M35 7L25 17" />
      </svg>
    ),
  },
  { key: 'legendFurniture', sign: <span className="h-4 w-9 rounded-sm border-2 border-walnut bg-walnut-soft" /> },
  { key: 'legendDimensions', sign: <span className="text-ui font-medium tabular-nums text-walnut-deep">290</span> },
];

export default function SketchGuidePage() {
  const t = useTranslations('SketchGuidePage');
  const tn = useTranslations('Nav');
  const { role } = useSessionRole();

  return (
    <PublicShell>
      <div className="flex flex-col gap-10 sm:gap-16">
        <div className="flex flex-col gap-6 sm:gap-8">
          <PageHeader title={t('title')} subtitle={t('subtitle')} />
          <div className="grid gap-10 lg:grid-cols-2 lg:items-start lg:gap-14">
            <PlanSheet className="min-w-0 lg:sticky lg:top-[89px]">
              <ul className="mt-1 flex flex-col gap-1.5 text-sm text-ink-2">
                {LEGEND.map(({ key, sign }) => (
                  <li key={key} className="flex items-start gap-3">
                    <span aria-hidden className={SIGN}>
                      {sign}
                    </span>
                    <span className="pt-0.5">{t(key)}</span>
                  </li>
                ))}
              </ul>
            </PlanSheet>

            {/* pe ecran lat doi cate doi, cu poza intreaga: pe foaie se citesc toate cotele */}
            <ol className="grid min-w-0 content-start gap-5 lg:grid-cols-2">
              {STEPS.map(({ key, picture }, i) => (
                <li key={key} className="overflow-hidden rounded-xl bg-surface shadow sm:max-lg:grid sm:max-lg:grid-cols-[236px_minmax(0,1fr)]">
                  <span className="relative block bg-surface-2 max-sm:aspect-[16/9] lg:aspect-[3/2]">
                    <RenderPicture name={picture} alt="" sizes="(min-width: 1024px) 256px, (min-width: 640px) 360px, 100vw" className="absolute inset-0 h-full object-cover" />
                    <StepNumber n={i + 1} className="absolute bottom-0 left-5 translate-y-1/2 shadow max-lg:hidden" />
                  </span>
                  <div className="p-5 lg:pt-8">
                    <div className="flex items-center gap-3">
                      <StepNumber n={i + 1} className="lg:hidden" />
                      <h2 className="heading-section min-w-0">{t(`steps.${key}.title`)}</h2>
                    </div>
                    <p className="mt-3 text-lead text-ink-2">{t(`steps.${key}.body`)}</p>
                    <p className="mt-2.5 flex items-start gap-2 text-sm text-muted-foreground">
                      <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-sage" />
                      {t(`steps.${key}.tip`)}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>

        {/* cererea o trimit clientii si vizitatorii */}
        {(!role || role === 'CLIENT') && (
          <CtaBand
            title={t('ctaTitle')}
            body={t('ctaHint')}
            href="/requests/new"
            label={tn('createRequest')}
            picture={
              <SafeRender
                name={['kitchen-mix', 'kitchen-finished']}
                alt=""
                sizes="(min-width: 1152px) 1104px, 100vw"
                className="object-[50%_45%]"
                fallback={<RoomCover roomTypes={['KITCHEN']} size="hero" ratio="fill" single />}
              />
            }
          />
        )}
      </div>
    </PublicShell>
  );
}
