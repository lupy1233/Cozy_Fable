import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { pageMetadata } from '../../_components/metadata';
import { PageMessages } from '@/i18n/page-messages';

// Colectiile sunt personale (cer login) → titlu propriu, dar noindex; acelasi
// titlu si pentru /boards/[id] (numele colectiei vine din API, client-side).
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  return pageMetadata(locale, 'boards', '/inspiration/boards', { noIndex: true });
}

export default function BoardsLayout({ children }: { children: ReactNode }) {
  return <PageMessages part="boards">{children}</PageMessages>;
}
