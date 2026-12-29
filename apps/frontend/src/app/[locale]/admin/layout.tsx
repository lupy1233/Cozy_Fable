import './_styles/fonts.css';
import './_styles/console.css';
import './_styles/console-extra.css';

import type { ReactNode } from 'react';
import { PageMessages } from '@/i18n/page-messages';
import { AdminArea } from './_shell/admin-area';

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <PageMessages part="admin">
      <AdminArea>{children}</AdminArea>
    </PageMessages>
  );
}
