import type { ReactNode } from 'react';
import { PageMessages } from '@/i18n/page-messages';

// Doar textele acestei parti a site-ului ajung in browser (i18n/page-messages.tsx).
export default function FirmRulesLayout({ children }: { children: ReactNode }) {
  return <PageMessages part="legal">{children}</PageMessages>;
}
