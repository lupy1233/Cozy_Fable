import type { ReactNode } from 'react';
import { AppShell } from '../_components/app-shell';
import { PageMessages } from '@/i18n/page-messages';

export default function RequestsLayout({ children }: { children: ReactNode }) {
  return (
    <PageMessages part="requests">
      <AppShell>{children}</AppShell>
    </PageMessages>
  );
}
