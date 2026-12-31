import type { Metadata } from 'next';
import { LEGAL_TERMS_VERSION } from '@marketplace/shared';
import { FirmTermsCta } from '../_components/firm-rules-cta';
import { LegalArticle } from '../_components/legal-article';
import { TERMS_SECTIONS, TERMS_SUMMARY } from '../_components/legal-sections';
import { pageMetadata } from '../_components/metadata';
import { PublicShell } from '../_components/public-shell';

// C1: Termeni si Conditii pentru clienti — continut integral din i18n (RO+EN).
// 2026-12-04: firmele au documentul lor, la /terms/firms.
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  return pageMetadata(locale, 'terms', '/terms');
}

export default function TermsPage() {
  return (
    <PublicShell>
      <LegalArticle page="terms" sections={TERMS_SECTIONS} summary={TERMS_SUMMARY} version={LEGAL_TERMS_VERSION}>
        <FirmTermsCta />
      </LegalArticle>
    </PublicShell>
  );
}
