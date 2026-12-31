'use client';

import { ArrowUpRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { SafeRender } from '@/components/media/render-picture';
import { Link } from '@/i18n/routing';

// Ghid "cum faci o schita", varianta scurta din pasul de fisiere al fiecarei camere: poza unei bucatarii desenate
// de mana, apoi patru pasi cu aceleasi texte ca pagina publica /sketch-guide (sfaturile raman doar acolo).

const stroke = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2.25,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
};

// Vignete pe grila 120×90 — compozitii aerisite, fara text in desen.
function StepMeasure() {
  return (
    <svg viewBox="0 0 120 90" {...stroke} aria-hidden="true">
      {/* peretele masurat, cu muchii de podea */}
      <path d="M22 14h76v44H22z" opacity={0.35} strokeWidth={1.6} />
      <path d="M22 58 14 70M98 58l8 12" opacity={0.35} strokeWidth={1.6} />
      {/* ruleta trasa de-a lungul peretelui */}
      <rect x="16" y="70" width="15" height="13" rx="3.5" strokeWidth={2} />
      <path d="M31 76.5h60" strokeWidth={2} />
      <path d="M91 72v9" strokeWidth={2} />
      <path d="M43 76.5v-4M55 76.5v-4M67 76.5v-4M79 76.5v-4" strokeWidth={1.4} opacity={0.65} />
    </svg>
  );
}

function StepDraw() {
  return (
    <svg viewBox="0 0 120 90" {...stroke} aria-hidden="true">
      {/* foaia de hartie usor rotita */}
      <path d="M20 16l60-6 6 62-60 6z" opacity={0.35} strokeWidth={1.6} />
      {/* conturul camerei desenat pe foaie */}
      <path d="M32 26v40h28M32 46h18M50 26v20" strokeWidth={2} />
      {/* creionul */}
      <path d="M92 28l14 14-24 24-17 5 5-17z" strokeWidth={2} />
      <path d="M88 32l10 10" strokeWidth={1.4} opacity={0.65} />
    </svg>
  );
}

function StepMark() {
  return (
    <svg viewBox="0 0 120 90" {...stroke} aria-hidden="true">
      {/* conturul camerei */}
      <rect x="16" y="12" width="88" height="66" rx="2" opacity={0.35} strokeWidth={1.6} />
      {/* usa cu arc */}
      <path d="M30 78V56M30 56a22 22 0 0 1 22 22" strokeWidth={2} />
      {/* fereastra — linie dubla */}
      <path d="M64 12h28M64 17.5h28" strokeWidth={2} />
      {/* priza marcata cu X + teava marcata cu cerc */}
      <path d="M88 44l9 9m0-9l-9 9" strokeWidth={2} />
      <circle cx="42" cy="34" r="5.5" strokeWidth={2} />
    </svg>
  );
}

function StepPhoto() {
  return (
    <svg viewBox="0 0 120 90" {...stroke} aria-hidden="true">
      <rect x="20" y="26" width="80" height="52" rx="8" />
      <path d="M44 26l7-10h18l7 10" />
      <circle cx="60" cy="52" r="15" />
      <circle cx="60" cy="52" r="6" strokeWidth={2} />
      <path d="M88 36h6" strokeWidth={2} />
    </svg>
  );
}

const STEPS = [
  { key: 'measure', Visual: StepMeasure },
  { key: 'draw', Visual: StepDraw },
  { key: 'mark', Visual: StepMark },
  { key: 'photo', Visual: StepPhoto },
] as const;

export function SketchGuide() {
  // aceleasi texte ca pagina publica /sketch-guide — un singur continut editorial
  const t = useTranslations('SketchGuidePage');
  const tc = useTranslations('Configurator');

  return (
    <div className="overflow-hidden rounded-xl bg-surface-2 shadow-well sm:grid sm:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <div className="relative aspect-[2/1] overflow-hidden bg-surface-3 sm:aspect-auto">
        <SafeRender
          name="kitchen-sketch"
          alt=""
          sizes="(max-width: 639px) 100vw, 320px"
          className="absolute inset-0 h-full w-full object-cover"
          fallback={
            <span className="picture-ground absolute inset-0 grid place-items-center text-walnut">
              <span className="h-24 w-32">
                <StepDraw />
              </span>
            </span>
          }
        />
      </div>
      <div className="flex flex-col gap-4 p-5 sm:p-6">
        <div>
          <h4 className="heading-card">{tc('sketchGuide.title')}</h4>
          <p className="mt-1 text-sm text-muted-foreground">{tc('sketchGuide.subtitle')}</p>
        </div>
        <ol className="flex flex-col gap-3.5">
          {STEPS.map(({ key, Visual }, i) => (
            <li key={key} className="flex items-center gap-3.5">
              <span className="grid h-14 w-14 shrink-0 place-items-center rounded-lg bg-surface text-walnut shadow-sm">
                <span className="h-9 w-12">
                  <Visual />
                </span>
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold">
                  {i + 1}. {t(`steps.${key}.title`)}
                </p>
                <p className="text-ui text-ink-2">{t(`steps.${key}.body`)}</p>
              </div>
            </li>
          ))}
        </ol>
        <Link href="/sketch-guide" target="_blank" className="quiet-link inline-flex min-h-11 items-center gap-1.5 self-start text-sm font-medium">
          {tc('sketchGuide.fullGuide')}
          <ArrowUpRight aria-hidden className="h-4 w-4" />
        </Link>
      </div>
    </div>
  );
}
