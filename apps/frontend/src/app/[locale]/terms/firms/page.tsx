import type { Metadata } from 'next';
import { LEGAL_TERMS_VERSION } from '@marketplace/shared';
import { FirmRulesCta } from '../../_components/firm-rules-cta';
import { LegalArticle } from '../../_components/legal-article';
import { FIRM_TERMS_PATH, FIRM_TERMS_SECTIONS, FIRM_TERMS_SUMMARY } from '../../_components/legal-sections';
import { pageMetadata } from '../../_components/metadata';
import { PublicShell } from '../../_components/public-shell';

// 2026-12-04: Termeni si Conditii pentru firme (contractul B2B) — continut integral din i18n (RO+EN).
// Valorile in vigoare (termene, puncte, praguri) raman pe /firm-rules, care face parte din acest contract.
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  return pageMetadata(locale, 'firmTerms', FIRM_TERMS_PATH);
}

export default function FirmTermsPage() {
  return (
    <PublicShell>
      <LegalArticle page="firmTerms" sections={FIRM_TERMS_SECTIONS} summary={FIRM_TERMS_SUMMARY} version={LEGAL_TERMS_VERSION}>
        <FirmRulesCta />
      </LegalArticle>
    </PublicShell>
  );
}
