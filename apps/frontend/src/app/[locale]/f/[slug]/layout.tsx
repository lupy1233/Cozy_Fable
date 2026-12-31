import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';
import { PageMessages } from '@/i18n/page-messages';

// PL-3: linkul personal al unei firme — nu se indexeaza (nu e o pagina a site-ului, ci a firmei)
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'BrandedForm' });
  return { title: t('metaTitle'), robots: { index: false, follow: false } };
}

export default function BrandedFormLayout({ children }: { children: ReactNode }) {
  return <PageMessages part="brandedForm">{children}</PageMessages>;
}
