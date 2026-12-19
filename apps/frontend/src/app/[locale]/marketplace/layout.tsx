import type { ReactNode } from 'react';
import { FirmArea } from '../_firm/firm-area';

export default function MarketplaceLayout({ children }: { children: ReactNode }) {
  return <FirmArea>{children}</FirmArea>;
}
