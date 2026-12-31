import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { firstRender, SafeRender } from '@/components/media/render-picture';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { FirmRulesLink } from '../firm-rules-link';
import styles from './firms-block.module.css';
import { glue } from './glue';
import { Question } from './question';
import { ANCHOR, SECTION_TITLE, space, WRAP } from './section';

const TOOLS = ['quoting', 'production'] as const;
const FIRM_QUESTIONS = ['f1', 'f2', 'f3', 'f4'] as const;
const PICTURES = ['detail-boards', 'kitchen-exploded'];

// Blocul pentru firme: singurul fond inchis al paginii, chiar deasupra subsolului, scurt. Fara preturi si fara fisiere de
// masina (docs/07, D-OR-38). id="firme"
export function FirmsBlock() {
  const t = useTranslations('LandingV2');
  const found = firstRender(PICTURES);
  return (
    <section id="firme" aria-labelledby="firms-title" className={cn(ANCHOR, space('normal'), styles.deep)}>
      <div className={cn(WRAP, 'lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-center lg:gap-x-20')}>
        <div>
          {/* alama e doar in liniuta: ca scris, pe nucul luminat, ar avea contrast 3:1 */}
          <p className="flex items-center gap-3 text-ui font-medium text-on-walnut/85 before:h-0.5 before:w-9 before:bg-brass-2 before:content-['']">
            {t('firms.kicker')}
          </p>
          <h2 id="firms-title" className={cn(SECTION_TITLE, 'mt-3')}>
            {t('firms.title')}
          </h2>
          <p className="mt-3 text-balance text-base text-on-walnut/90 lg:mt-4 lg:text-lg lg:leading-7">{glue(t('firms.body'))}</p>
          <dl className="mt-7 lg:mt-9">
            {TOOLS.map((k) => (
              <div key={k} className="border-t border-on-walnut/25 py-3.5 sm:grid sm:grid-cols-[132px_minmax(0,1fr)] sm:items-baseline sm:gap-x-4">
                <dt className="heading-section">{t(`firms.${k}.title`)}</dt>
                <dd className="text-pretty text-lead text-on-walnut/90">{glue(t(`firms.${k}.body`))}</dd>
              </div>
            ))}
          </dl>
          <p className="border-t border-on-walnut/25 pt-3.5 text-pretty text-sm text-on-walnut/80">{glue(t('firms.plans'))}</p>
        </div>
        {found && (
          <div className={cn(styles.picture, found === 'detail-boards' ? styles.boards : 'bg-walnut-deep')}>
            <SafeRender
              name={PICTURES}
              alt=""
              sizes="(min-width: 1024px) 52vw, 100vw"
              className="aspect-[3/2] w-full object-cover object-[50%_60%] sm:aspect-[2/1] lg:aspect-auto lg:h-full"
            />
          </div>
        )}
        <div className="mt-8 flex flex-col items-center gap-1 sm:flex-row sm:gap-6 lg:col-span-2 lg:mt-10">
          <Button asChild variant="onWalnut" size="xl" className="w-full sm:w-auto">
            <Link href="/register?role=company">{t('firms.cta')}</Link>
          </Button>
          <FirmRulesLink className="quiet-link text-base text-on-walnut hover:text-on-walnut">{t('firms.rules')}</FirmRulesLink>
        </div>
        <div className="mt-6 border-b border-on-walnut/25 lg:col-span-2 lg:mt-10">
          <Question deep question={t('faq.firms')}>
            <dl className="grid gap-x-16 gap-y-6 pt-1 lg:grid-cols-2">
              {FIRM_QUESTIONS.map((n) => (
                <div key={n}>
                  <dt className="font-medium text-on-walnut">{t(`faq.${n}.q`)}</dt>
                  <dd className="mt-1">
                    <p>{glue(t(`faq.${n}.a`))}</p>
                    {n === 'f2' && (
                      <FirmRulesLink className="quiet-link text-on-walnut underline hover:text-on-walnut">{t('firms.rules')}</FirmRulesLink>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          </Question>
        </div>
      </div>
    </section>
  );
}
