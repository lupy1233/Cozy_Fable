import type { Metadata } from 'next';
import { LandingJsonLd } from './_components/landing/json-ld';
import { LandingPage } from './_components/landing/landing-page';
import { pageMetadata } from './_components/metadata';
import { PageMessages } from '@/i18n/page-messages';

// Prima pagina. Blocurile si ordinea lor: _components/landing/landing-page.tsx.

type Props = { params: Promise<{ locale: string }> };

// titlul complet al site-ului (fara sablonul '%s · Cozy Home') + canonical/hreflang/OG
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  return pageMetadata(locale, 'home', '/', { absoluteTitle: true });
}

export default async function HomePage({ params }: Props) {
  const { locale } = await params;
  return (
    <>
      <LandingJsonLd locale={locale} />
      <PageMessages part="home">
        <LandingPage />
      </PageMessages>
    </>
  );
}
