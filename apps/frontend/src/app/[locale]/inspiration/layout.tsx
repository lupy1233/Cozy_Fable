import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { pageMetadata } from '../_components/metadata';
import { PageMessages } from '@/i18n/page-messages';

// Galeria e client component ('use client' in page.tsx), deci titlul/SEO vin
// din acest layout de trecere (audit 2026-08-19 P1). Colectiile (boards/)
// isi suprascriu metadata in layout-ul lor.
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  return pageMetadata(locale, 'inspiration', '/inspiration');
}

export default function InspirationLayout({ children }: { children: ReactNode }) {
  return <PageMessages part="inspiration">{children}</PageMessages>;
}
