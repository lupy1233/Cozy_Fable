'use client';

import { Check } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { SafeRender } from '@/components/media/render-picture';
import { cn } from '@/lib/utils';
import { type StartMode, useConfiguratorStore } from '@/stores/configurator-store';
import { useDirectCompany } from './wizard-frame';

// Pasul "Cum pornim?" — prima faza a configuratorului (PO r9: pas separat, nu
// dialog; optiunile pe cartonase mari, in limbajul cardurilor de raspuns).
// Click pe cartonas = alegerea modului + avans direct la cos; revenirea din cos
// arata cardul ales selectat.
// Aceeasi bucatarie in trei stari: gata (stii ce vrei), desenata cu cote (ai proiect),
// pe jumatate desen (te ajuta o firma). Desenele de mai jos raman pentru cand imaginile lipsesc.

const ink = 'currentColor';

/* Am proiect: plansa tehnica cu cote si sigiliu de bifa */
function IlluOwnProject({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 90" fill="none" className={className} aria-hidden
      stroke={ink} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
      <rect x="22" y="12" width="76" height="58" rx="3" />
      <path d="M34 26h30M34 36h44M34 46h22" strokeWidth={2.25} opacity={0.55} />
      <path d="M34 58h16" strokeWidth={2.25} opacity={0.55} />
      {/* cota de alama sub plansa */}
      <path d="M22 78h76M22 74v8M98 74v8" strokeWidth={2} opacity={0.7} />
      {/* sigiliul: proiectul e gata */}
      <circle cx="88" cy="56" r="12" fill="hsl(var(--card))" />
      <circle cx="88" cy="56" r="12" />
      <path d="M82.5 56l4 4 7.5-8.5" />
    </svg>
  );
}

/* Stiu ce vreau: carduri de raspuns cu bifa — formularul ghidat */
function IlluGuided({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 90" fill="none" className={className} aria-hidden
      stroke={ink} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
      <rect x="14" y="20" width="28" height="40" rx="4" />
      <rect x="46" y="14" width="28" height="46" rx="4" />
      <rect x="78" y="20" width="28" height="40" rx="4" />
      <path d="M53 32l5 5 9-10" />
      <path d="M20 70c24 8 56 8 80 0" strokeWidth={2.25} opacity={0.5} />
    </svg>
  );
}

/* Am nevoie de ajutor: schita inceputa + creionul proiectantului si "?" */
function IlluDesignHelp({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 90" fill="none" className={className} aria-hidden
      stroke={ink} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
      <path d="M18 66V30l20-12 20 12v36" />
      <path d="M18 66h40" />
      <path d="M30 66V50h16v16" strokeWidth={2.25} opacity={0.6} />
      {/* creionul care continua desenul */}
      <path d="M66 62l26-26" />
      <path d="M92 36l8-8 6 6-8 8z" />
      <path d="M66 62l-3 9 9-3z" strokeWidth={2.5} />
      {/* semnul intrebarii: aici intra proiectantul */}
      <path d="M78 16c0-5 4-8 9-8s9 3 9 8c0 6-9 5-9 12" strokeWidth={2.5} opacity={0.75} />
      <path d="M87 34v.5" strokeWidth={3.5} opacity={0.75} />
    </svg>
  );
}

// varianta recomandata e prima (Hick): pe telefon e si prima vazuta
const OPTIONS: {
  mode: StartMode;
  picture: string;
  Illu: React.ComponentType<{ className?: string }>;
}[] = [
  { mode: 'STANDARD', picture: 'kitchen-finished', Illu: IlluGuided },
  { mode: 'OWN_PROJECT', picture: 'kitchen-sketch', Illu: IlluOwnProject },
  { mode: 'DESIGN_HELP', picture: 'kitchen-mix', Illu: IlluDesignHelp },
];

export function StartModeStep({
  value,
  onPick,
}: {
  value: StartMode | null;
  onPick: (mode: StartMode) => void;
}) {
  const t = useTranslations('Configurator');
  const direct = useDirectCompany() !== undefined;
  // camerele aduse de pe prima pagina se vad de la primul ecran: omul stie ca nu s-au pierdut
  const locale = useLocale();
  const rooms = useConfiguratorStore((s) => s.roomInstances);
  const chosen = [...new Set(rooms.map((r) => t(`rooms.type.${r.roomType}`).split(' / ')[0].toLocaleLowerCase(locale)))].join(', ');

  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      <div>
        <h2 className="section-title">{t('start.title')}</h2>
        <p className="mt-1.5 text-lead text-muted-foreground max-sm:hidden">{t('start.subtitle')}</p>
        {chosen && <p className="mt-1.5 text-lead">{t('start.chosen', { rooms: chosen })}</p>}
      </div>

      <div className="grid gap-3 sm:grid-cols-3 sm:gap-5">
        {OPTIONS.map(({ mode, picture, Illu }) => {
          const selected = value === mode;
          return (
            <button
              key={mode}
              type="button"
              onClick={() => onPick(mode)}
              aria-pressed={selected}
              className={cn(
                'lift-card group relative grid grid-cols-[104px_minmax(0,1fr)] content-start gap-x-3.5 rounded-xl p-2.5 text-left',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut focus-visible:ring-offset-2',
                'sm:flex sm:flex-col sm:p-2.5 sm:pb-5',
                selected
                  ? 'bg-walnut-soft shadow-[0_0_0_2px_hsl(var(--walnut))]'
                  : 'bg-surface shadow-[0_0_0_1px_hsl(var(--border)),0_6px_20px_-6px_rgba(46,33,20,0.12)]',
              )}
            >
              <span className="photo-frame relative block overflow-hidden rounded-lg bg-surface-3 max-sm:aspect-[4/5] max-sm:self-start sm:aspect-[3/2]">
                <SafeRender
                  name={picture}
                  // pe telefon rama e in picioare: varianta inalta arata mobila, nu o fasie din ea
                  phone={`${picture}-tall`}
                  alt=""
                  eager
                  sizes="330px"
                  phoneSizes="130px"
                  className="lift-photo absolute inset-0 h-full w-full object-cover"
                  fallback={
                    <span className="absolute inset-0 grid place-items-center p-4 text-walnut">
                      <Illu className="h-full max-h-32 w-auto" />
                    </span>
                  }
                />
                {selected && (
                  <span className="absolute left-2 top-2 grid h-6 w-6 place-items-center rounded-full bg-walnut text-on-walnut shadow-sm">
                    <Check aria-hidden className="h-3.5 w-3.5" strokeWidth={3} />
                  </span>
                )}
              </span>

              {/* titlul e primul text al butonului: numele lui incepe cu el */}
              <span className="flex min-w-0 flex-col items-start py-0.5 pr-1 sm:flex-1 sm:px-2.5 sm:pt-4">
                <span className="heading-card block text-balance leading-snug sm:text-xl">{t(`start.${mode}.title`)}</span>
                {mode === 'STANDARD' && (
                  <span className="mt-1.5 inline-flex h-6 items-center rounded-full bg-sage-soft px-2.5 text-xs font-medium text-ink-2">
                    {t('start.recommended')}
                  </span>
                )}
                {mode === 'DESIGN_HELP' && (
                  <span className="mt-1.5 inline-flex h-6 items-center rounded-full bg-brass/15 px-2.5 text-xs font-medium text-ink-2">
                    {t('start.DESIGN_HELP.badge')}
                  </span>
                )}
                <span className="mt-1.5 block text-ui leading-relaxed text-muted-foreground sm:text-sm">{t(mode === 'DESIGN_HELP' && direct ? 'direct.texts.startDesignHelp' : `start.${mode}.desc`)}</span>
                <span className="mt-auto hidden pt-4 text-sm font-semibold text-walnut underline-offset-4 group-hover:underline sm:block">
                  {t('start.pick')}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
