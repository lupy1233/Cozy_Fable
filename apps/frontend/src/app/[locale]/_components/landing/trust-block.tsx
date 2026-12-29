import { Check, EyeOff } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { SafeRender } from '@/components/media/render-picture';
import { cn } from '@/lib/utils';
import { glue } from './glue';
import { ANCHOR, SECTION_TITLE, space, WRAP } from './section';

// Intai temerile clientului (ce se intampla daca iese prost, banii), apoi ce spunem despre firme si despre pret.
const FACTS = ['problem', 'contract', 'verified', 'cost'] as const;
// ce vede o firma inainte sa preia cererea (Politica de confidentialitate, „Cui trimitem date”; bugetul: docs/03, 4.1);
// dupa preluare le vede pe toate
const ROWS = [
  { key: 'project', before: true },
  { key: 'area', before: true },
  { key: 'budget', before: true },
  { key: 'name', before: false },
  { key: 'address', before: false },
  { key: 'contact', before: false },
] as const;
const FIRST_HIDDEN = ROWS.findIndex((r) => !r.before);

// „Ce e bine sa stii din prima”: patru fapte din Termeni, apoi tabelul „Ce vede o firma”, ca o foaie peste holul casei.
// id="siguranta". Aici se spune, o singura data pe pagina, ca toate camerele sunt imagini 3D.
export function TrustBlock() {
  const t = useTranslations('LandingV2.trust');
  return (
    <section id="siguranta" aria-labelledby="trust-title" className={cn(ANCHOR, space('wide', 'none'), 'overflow-x-clip')}>
      <div className={cn(WRAP, 'xl:grid xl:grid-cols-[290px_minmax(0,1fr)] xl:gap-x-12')}>
        <h2 id="trust-title" className={SECTION_TITLE}>
          {t('title')}
        </h2>
        <ul className="mt-7 grid gap-y-5 sm:grid-cols-2 sm:gap-x-10 sm:gap-y-8 lg:mt-10 xl:mt-2 xl:gap-y-10">
          {FACTS.map((k) => (
            <li
              key={k}
              className="relative border-t border-border-2/80 pt-4 before:absolute before:-top-px before:left-0 before:h-0.5 before:w-9 before:bg-brass before:content-['']"
            >
              <h3 className="heading-section text-balance">{t(`${k}.title`)}</h3>
              <p className="mt-1.5 text-pretty text-lead text-muted-foreground">
                {glue(t(`${k}.body`))}
                {/* limita verificarii sta in acelasi rand cu ea, nu intr-o nota mai mica */}
                {k === 'verified' && <> <span>{glue(t('verified.limit'))}</span></>}
              </p>
            </li>
          ))}
        </ul>
      </div>

      {/* inaltimea holului creste cu latimea lui: altfel, pe ecranele late, poza taie dulapul de sus */}
      <div className="relative mt-12 lg:mt-20 lg:[--hall:clamp(500px,35vw,620px)]">
        <div className="photo-frame relative h-[clamp(240px,50vw,480px)] overflow-hidden bg-surface-3 lg:absolute lg:right-0 lg:top-0 lg:h-[var(--hall)] lg:w-[calc(50%+72px)] lg:rounded-l-xl lg:shadow-sheet">
          <SafeRender
            name={['room-hallway', 'room-bedroom', 'kitchen-finished']}
            alt=""
            sizes="(min-width: 1024px) calc(50vw + 72px), 100vw"
            className="h-full w-full object-cover object-[50%_48%] lg:object-[50%_60%]"
          />
        </div>
        <div className={cn(WRAP, 'relative lg:flex lg:min-h-[var(--hall)] lg:items-center')}>
          <SeesTable className="-mt-8 lg:mt-0 lg:w-[584px] lg:shrink-0" />
          {/* sta in umbra coalei de deasupra: griul obisnuit ar cobori sub contrastul cerut */}
          <p className="mt-4 text-xs text-ink-2 lg:absolute lg:-bottom-9 lg:right-6 lg:mt-0">{t('pictures')}</p>
        </div>
      </div>
    </section>
  );
}

// Tabel adevarat (randuri si coloane numite). Cele trei randuri ascunse stau sub o singura fasie:
// se vede dintr-o privire ce e acoperit pana cand firma preia cererea.
function SeesTable({ className }: { className?: string }) {
  const t = useTranslations('LandingV2.trust.sees');
  const cell = 'h-11 py-2.5 pl-3 text-left align-middle text-sm';
  return (
    <div className={cn('relative rounded-xl bg-surface px-4 pb-4 pt-3.5 shadow-lg lg:px-7 lg:pb-6 lg:pt-6', className)}>
      <table className="w-full border-separate border-spacing-0">
        <caption className="heading-section pb-1 text-left">{t('title')}</caption>
        <thead>
          <tr>
            <td className="w-[44%] sm:w-[47%]" />
            <th scope="col" className="w-[30%] sm:w-[28%] pb-2 pl-3 pt-1 text-left align-bottom text-xs font-medium text-muted-foreground">
              {t('before')}
            </th>
            <th scope="col" className="w-[26%] sm:w-[25%] pb-2 pl-3 pt-1 text-left align-bottom text-xs font-medium text-muted-foreground">
              {t('after')}
            </th>
          </tr>
        </thead>
        <tbody>
          {ROWS.map(({ key, before }, i) => (
            <tr key={key}>
              <th scope="row" className={cn(cell, 'border-t border-border pl-0 pr-2 font-normal text-ink-2')}>
                {t(`rows.${key}`)}
              </th>
              <td
                className={cn(
                  cell,
                  before
                    ? 'border-t border-border'
                    : ['bg-walnut-soft', i === FIRST_HIDDEN && 'rounded-t-lg', i === ROWS.length - 1 && 'rounded-b-lg'],
                )}
              >
                {before ? <Sees>{t('states.sees')}</Sees> : <Hidden>{t('states.hidden')}</Hidden>}
              </td>
              <td className={cn(cell, 'border-t border-border')}>
                <Sees>{t('states.sees')}</Sees>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-pretty text-sm text-muted-foreground">{glue(t('note'))}</p>
    </div>
  );
}

function Sees({ children }: { children: string }) {
  return (
    <span className="flex items-center gap-1.5 font-semibold text-sage-ink">
      <Check aria-hidden className="size-4 shrink-0" />
      {children}
    </span>
  );
}

function Hidden({ children }: { children: string }) {
  return (
    <span className="flex items-center gap-1.5 font-medium text-walnut-deep">
      <EyeOff aria-hidden className="size-4 shrink-0" />
      {children}
    </span>
  );
}
