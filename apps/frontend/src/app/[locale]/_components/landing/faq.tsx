import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { SafeRender } from '@/components/media/render-picture';
import { glue } from './glue';
import { Question } from './question';
import { LandingSection, SECTION_TITLE } from './section';

// ordinea in care le are clientul: intai banii si contul, la urma ordinea ofertelor. Verificarea firmelor, contractul,
// datele personale si garantia sunt in TrustBlock. Aceeasi lista face si datele structurate (json-ld.tsx).
export const CLIENT_QUESTIONS = ['11', '10', '2', '5', '6', '7', '9', '12'] as const;
// raspunsurile care se sprijina pe Termeni duc la ei
const WITH_TERMS: readonly string[] = ['7'];

// Intrebarile clientului. id="intrebari"
export function Faq() {
  const t = useTranslations('LandingV2.faq');
  const tn = useTranslations('Nav');
  return (
    <LandingSection
      id="intrebari"
      labelledBy="faq-title"
      top="wide"
      bottom="none"
      wrapClassName="lg:grid lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)] lg:gap-x-16 xl:gap-x-24"
    >
      <div>
        <h2 id="faq-title" className={SECTION_TITLE}>
          {t('title')}
        </h2>
        {/* doar pe desktop, unde coloana titlului ar ramane goala; pe telefon intrebarile vin imediat */}
        <div className="photo-frame relative mt-9 hidden overflow-hidden rounded-xl bg-surface-3 shadow-sheet lg:block">
          <SafeRender
            name={['detail-drawer', 'room-office']}
            alt=""
            sizes="(min-width: 1024px) 540px, 1px"
            className="aspect-square w-full object-cover"
          />
        </div>
      </div>
      <div className="mt-6 border-b border-border-2/70 lg:mt-2 lg:self-start">
        {CLIENT_QUESTIONS.map((n, i) => (
          <Question key={n} question={t(`${n}.q`)} open={i === 0}>
            <p>{glue(t(`${n}.a`))}</p>
            {WITH_TERMS.includes(n) && (
              <Link href="/terms" className="quiet-link underline">
                {tn('terms')}
              </Link>
            )}
          </Question>
        ))}
      </div>
    </LandingSection>
  );
}
