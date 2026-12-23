import {
  Building2,
  ClipboardList,
  Images,
  Layers,
  LayoutDashboard,
  Ruler,
  Scale,
  ScrollText,
  ServerCog,
  Settings2,
  ShieldAlert,
  Undo2,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { AdminKpiDto } from '@marketplace/shared';
import { CalendarDays, CreditCard } from '../_ui/icons';

// Zonele consolei, intr-un singur loc (2026-12-10): meniul din stanga, ghidul de pe tabloul de
// bord si caseta „Ce poti face aici” de pe fiecare pagina citesc aceeasi lista. Textele stau in
// Admin.nav.<key> (numele) si Admin.guide.areas.<key> (hint / actions / note).
export type AdminAreaKey =
  | 'dashboard'
  | 'companies'
  | 'disputes'
  | 'withdrawals'
  | 'payments'
  | 'requests'
  | 'users'
  | 'contactDetections'
  | 'audit'
  | 'inspiration'
  | 'settings'
  | 'supplierCatalog'
  | 'sizing'
  | 'calendar'
  | 'jobs';

export type AdminAreaGroup = 'todo' | 'records' | 'content' | 'config';

// Contorul „de rezolvat” al unei zone, din KPI (null = zona nu are sau nu se stie)
export type AdminCountKey =
  | 'pendingCompanies'
  | 'openDisputes'
  | 'pendingWithdrawals'
  | 'pendingPayments'
  | 'openProjectCases'
  | 'failedJobs';

export interface AdminArea {
  key: AdminAreaKey;
  href: string;
  icon: LucideIcon;
  group: AdminAreaGroup | null;
  count?: AdminCountKey;
}

export const ADMIN_AREAS: readonly AdminArea[] = [
  { key: 'dashboard', href: '/admin', icon: LayoutDashboard, group: null },
  // de rezolvat
  { key: 'companies', href: '/admin/companies', icon: Building2, group: 'todo', count: 'pendingCompanies' },
  { key: 'disputes', href: '/admin/disputes', icon: Scale, group: 'todo', count: 'openDisputes' },
  { key: 'withdrawals', href: '/admin/withdrawals', icon: Undo2, group: 'todo', count: 'pendingWithdrawals' },
  { key: 'payments', href: '/admin/payments', icon: CreditCard, group: 'todo', count: 'pendingPayments' },
  // evidenta
  // E-admin-platform-3: proiectele acceptate (cazuri raportate, intarziate, inchidere)
  { key: 'requests', href: '/admin/requests', icon: ClipboardList, group: 'records', count: 'openProjectCases' },
  { key: 'users', href: '/admin/users', icon: Users, group: 'records' },
  // E-admin-platform-45: date de contact gasite in texte libere (read-only)
  { key: 'contactDetections', href: '/admin/contact-detections', icon: ShieldAlert, group: 'records' },
  { key: 'audit', href: '/admin/audit', icon: ScrollText, group: 'records' },
  // continut
  { key: 'inspiration', href: '/admin/inspiration', icon: Images, group: 'content' },
  // configurare
  { key: 'settings', href: '/admin/settings', icon: Settings2, group: 'config' },
  // OR-3: materialele si preturile de lista din care isi aleg firmele catalogul (Ofertare)
  { key: 'supplierCatalog', href: '/admin/supplier-catalog', icon: Layers, group: 'config' },
  // E-admin-platform-25: punctele optiunilor din chestionar si calendarul de lucru (punti)
  { key: 'sizing', href: '/admin/sizing', icon: Ruler, group: 'config' },
  { key: 'calendar', href: '/admin/calendar', icon: CalendarDays, group: 'config' },
  { key: 'jobs', href: '/admin/jobs', icon: ServerCog, group: 'config', count: 'failedJobs' },
];

export const ADMIN_GROUP_ORDER: readonly (AdminAreaGroup | null)[] = [null, 'todo', 'records', 'content', 'config'];

export function adminAreasIn(group: AdminAreaGroup | null): AdminArea[] {
  return ADMIN_AREAS.filter((a) => a.group === group);
}

/** Numarul „de rezolvat” al unei zone; null cand KPI-ul nu il da (server vechi / coada necitita). */
export function adminCount(kpi: AdminKpiDto | undefined, key: AdminCountKey): number | null {
  if (!kpi) return null;
  switch (key) {
    case 'pendingCompanies':
      return kpi.companiesByStatus?.PENDING_VERIFICATION ?? 0;
    case 'openDisputes':
      return kpi.openDisputes ?? 0;
    case 'pendingPayments':
      return kpi.pendingPayments ?? 0;
    case 'pendingWithdrawals':
      return kpi.pendingWithdrawals ?? null;
    case 'openProjectCases':
      return kpi.openProjectCases ?? null;
    case 'failedJobs':
      return kpi.failedJobs ?? null;
  }
}

/** Lista actiunilor unei zone din mesaje (chei numerotate 0..n in Admin.guide.areas.<key>.actions). */
export function areaActions(
  t: { has: (key: string) => boolean; (key: string): string },
  area: AdminAreaKey,
): string[] {
  const out: string[] = [];
  for (let i = 0; i < 12 && t.has(`areas.${area}.actions.${i}`); i++) out.push(t(`areas.${area}.actions.${i}`));
  return out;
}
