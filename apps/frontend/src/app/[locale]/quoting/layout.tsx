import type { ReactNode } from 'react';
import { AppHeader } from '../_components/app-header';
import { FirmArea } from '../_firm/firm-area';
import { PageMessages } from '@/i18n/page-messages';

// OR-4 — Ofertare: zona de lucru pe toata inaltimea ferestrei (lista si panoul lateral isi gestioneaza
// singure derularea). Firma o vede in consola ei, cu meniul strans ca sa ramana loc; ceilalti (vizitator,
// client) primesc antetul obisnuit si ecranul de acces al paginii.
export default function QuotingLayout({ children }: { children: ReactNode }) {
  return (
    <PageMessages part="quoting">
      <FirmArea
        workspace
        fallback={
          <div className="flex h-dvh flex-col">
            <AppHeader />
            <main className="mx-auto flex min-h-0 w-full max-w-screen-2xl flex-1 flex-col px-3 py-2 sm:px-4">{children}</main>
          </div>
        }
      >
        {children}
      </FirmArea>
    </PageMessages>
  );
}
