import { useTranslations } from 'next-intl';
import { SITE_NAME, SITE_URL } from '../metadata';
import { CLIENT_QUESTIONS } from './faq';

type Qa = { q: string; a: string };

// Date structurate pentru cautare: cine suntem (Organization), site-ul (WebSite) si intrebarile clientului (FAQPage).
// Intrebarile vin din aceeasi lista si din aceleasi texte ca sectiunea vizibila (Faq), niciodata dintr-o copie.
// E un bloc de date, nu un script care ruleaza, deci politica de securitate (CSP) nu il opreste.
// Identitatea juridica a operatorului NU sta aici (depozitul e public): footerul o ia de pe server.
export function landingJsonLd(locale: string, questions: readonly Qa[]) {
  const page = `${SITE_URL}/${locale}`;
  const organization = `${SITE_URL}/#organization`;
  const website = `${SITE_URL}/#website`;
  return {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'Organization', '@id': organization, name: SITE_NAME, url: SITE_URL, logo: `${SITE_URL}/apple-icon` },
      { '@type': 'WebSite', '@id': website, name: SITE_NAME, url: page, inLanguage: locale, publisher: { '@id': organization } },
      {
        '@type': 'FAQPage',
        '@id': `${page}#intrebari`,
        inLanguage: locale,
        isPartOf: { '@id': website },
        mainEntity: questions.map(({ q, a }) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
      },
    ],
  };
}

export function LandingJsonLd({ locale }: { locale: string }) {
  const t = useTranslations('LandingV2.faq');
  const questions = CLIENT_QUESTIONS.map((n) => ({ q: t(`${n}.q`), a: t(`${n}.a`) }));
  const json = JSON.stringify(landingJsonLd(locale, questions)).replace(/</g, '\\u003c');
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />;
}
