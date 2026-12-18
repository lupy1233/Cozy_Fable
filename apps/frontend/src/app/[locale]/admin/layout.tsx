'use client';

import './_styles/fonts.css';
import './_styles/console.css';
import './_styles/console-extra.css';

import type { ReactNode } from 'react';
import { useMe } from '@/hooks/use-auth';
import { RoleOnlyScreen, useRequireAuth } from '@/lib/require-auth';
import { BillingReadinessBanner } from './_components/billing-readiness-banner';
import { AdminShell } from './_shell/admin-shell';
import { Loading } from './_ui';

// Cadrul tuturor paginilor /admin (design Ivoriu, 2026-12-18): stilurile consolei se incarca doar
// aici, iar garda de rol sta intr-un singur loc — fara sesiune → login cu intoarcere; alt rol →
// ecranul de acces. Clopotelul, contul si contoarele se monteaza doar pentru admin.
export default function AdminLayout({ children }: { children: ReactNode }) {
  const auth = useRequireAuth('ADMIN');
  const isAdmin = useMe().data?.role === 'ADMIN';
  return (
    <AdminShell signedIn={isAdmin}>
      {isAdmin && <BillingReadinessBanner />}
      {auth.status === 'loading' ? <Loading rows={8} /> : auth.status === 'wrongRole' ? <RoleOnlyScreen role="ADMIN" /> : children}
    </AdminShell>
  );
}
