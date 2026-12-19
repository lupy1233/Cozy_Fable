import { Building2, Calculator, ClipboardCheck, Inbox, LayoutDashboard, MessageSquare, Wallet, type LucideIcon } from 'lucide-react';

// Zonele consolei firmei, intr-un singur loc: meniul din stanga si ghidul citesc aceeasi lista.
// Numele vin din Nav.<key> (aceleasi ca in antetul vechi), explicatiile din Firm.areas.<key>.
export type FirmAreaKey = 'panel' | 'marketplace' | 'claims' | 'quoting' | 'messages' | 'wallet' | 'company';

export interface FirmArea {
  key: FirmAreaKey;
  href: string;
  icon: LucideIcon;
}

export const FIRM_GROUPS: readonly { key: 'home' | 'work' | 'firm'; areas: readonly FirmArea[] }[] = [
  { key: 'home', areas: [{ key: 'panel', href: '/dashboard', icon: LayoutDashboard }] },
  {
    key: 'work',
    areas: [
      { key: 'marketplace', href: '/marketplace', icon: Inbox },
      { key: 'claims', href: '/marketplace/claims', icon: ClipboardCheck },
      { key: 'quoting', href: '/quoting', icon: Calculator },
      { key: 'messages', href: '/marketplace/messages', icon: MessageSquare },
    ],
  },
  {
    key: 'firm',
    areas: [
      { key: 'wallet', href: '/marketplace/wallet', icon: Wallet },
      { key: 'company', href: '/company', icon: Building2 },
    ],
  },
];
