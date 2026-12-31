import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { formatLei } from '@/lib/money';
import { DEMO_FIRMS, LandingCompareDemo } from '../landing-compare-demo';
import { glue } from './glue';
import { LandingCta } from './landing-cta';
import s from './offers-block.module.css';
import { LandingSection, SECTION_LEAD, SECTION_TITLE } from './section';

// Tabelul celor trei oferte, pe fondul lui (langa o bucatarie, cifrele par pretul ei). Cifrele din propozitie se citesc
// din acelasi exemplu ca tabelul, deci nu se pot contrazice. Pe telefon butonul sta sub tabel, pe ecranele late sub cuvinte.
export function OffersBlock() {
  const t = useTranslations('LandingV2.offers');
  const locale = useLocale();
  const format = useFormatter();
  const { price, totalWithVat } = DEMO_FIRMS.find((f) => f.key === 'firmB')!;
  return (
    <LandingSection labelledBy="offers-title" top="normal" bottom="tight" wrapClassName={s.layout}>
      <div className={s.words}>
        <h2 id="offers-title" className={SECTION_TITLE}>
          {t('title')}
        </h2>
        <p className={`${SECTION_LEAD} mt-2.5 lg:mt-5`}>
          {glue(t('body', { start: formatLei(price, locale).replace(' ', '\u00a0'), total: format.number(totalWithVat) }))}
        </p>
      </div>
      <div className={s.table}>
        <LandingCompareDemo />
      </div>
      <LandingCta className={s.cta} buttonClassName="w-full sm:w-auto sm:self-start" />
    </LandingSection>
  );
}
