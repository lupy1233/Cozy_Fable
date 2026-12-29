import type { ReactNode } from 'react';
import { PageMessages } from '@/i18n/page-messages';

// Paginile de proba (doar in dezvoltare) primesc toate textele.
export default function DevLayout({ children }: { children: ReactNode }) {
  return <PageMessages part="all">{children}</PageMessages>;
}
