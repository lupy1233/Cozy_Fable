import type { ReactNode } from 'react';
import { FirmArea } from '../_firm/firm-area';
import { PageMessages } from '@/i18n/page-messages';

export default function CompanyLayout({ children }: { children: ReactNode }) {
  return (
    <PageMessages part="company">
      <FirmArea>{children}</FirmArea>
    </PageMessages>
  );
}
