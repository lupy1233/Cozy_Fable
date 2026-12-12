import type { ReactNode } from 'react';
import { AppHeader } from '../_components/app-header';

// OR-4 — Ofertare: antetul aplicatiei + zona de lucru pe toata inaltimea ferestrei (lista si panoul lateral isi
// gestioneaza singure derularea), mai lata decat AppShell (max-w-6xl nu incape lista cu panoul la 1366 px).
export default function QuotingLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-dvh flex-col">
      <AppHeader />
      <main className="mx-auto flex min-h-0 w-full max-w-screen-2xl flex-1 flex-col px-3 py-2 sm:px-4">{children}</main>
    </div>
  );
}
