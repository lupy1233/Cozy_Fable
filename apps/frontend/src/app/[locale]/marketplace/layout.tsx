import type { ReactNode } from 'react';
import { FirmArea } from '../_firm/firm-area';
import { PageMessages } from '@/i18n/page-messages';

export default function MarketplaceLayout({ children }: { children: ReactNode }) {
  return (
    <PageMessages part="marketplace">
      <FirmArea>{children}</FirmArea>
    </PageMessages>
  );
}
