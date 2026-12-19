'use client';

import '../admin/_styles/fonts.css';
import '../admin/_styles/console.css';
import '../admin/_styles/console-extra.css';
import './firm.css';

import type { ReactNode } from 'react';
import { useSessionRole } from '@/hooks/use-auth';
import { AppShell } from '../_components/app-shell';
import { FirmShell } from './firm-shell';

// Cadrul paginilor firmei. Consola apare doar pentru contul de firma; clientul sau vizitatorul
// ajuns pe un link de firma vede antetul obisnuit al site-ului si ecranul de acces al paginii.
// Rolul vine din indiciul de sesiune, deci cadrul potrivit apare de la prima desenare.
export function FirmArea({
  workspace,
  fallback,
  children,
}: {
  /** pagini cu zona de lucru proprie, pe toata inaltimea ferestrei (Ofertare) */
  workspace?: boolean;
  /** ce vad celelalte roluri; implicit AppShell cu aceeasi pagina */
  fallback?: ReactNode;
  children: ReactNode;
}) {
  const { role } = useSessionRole();
  if (role !== 'COMPANY_USER') return fallback ?? <AppShell>{children}</AppShell>;
  return <FirmShell workspace={workspace}>{children}</FirmShell>;
}
