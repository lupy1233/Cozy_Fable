import type { Metadata } from 'next';
import { CookiesArticle } from '../_components/cookies-article';
import { COOKIES_PATH } from '../_components/legal-sections';
import { pageMetadata } from '../_components/metadata';
import { PublicShell } from '../_components/public-shell';

// 2026-12-04: Politica de cookie-uri — ce salveaza Platforma in browser, de ce si pentru cat timp.
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  return pageMetadata(locale, 'cookies', COOKIES_PATH);
}

export default function CookiesPage() {
  return (
    <PublicShell>
      <CookiesArticle />
    </PublicShell>
  );
}
