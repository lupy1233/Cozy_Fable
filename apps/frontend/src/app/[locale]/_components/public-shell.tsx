import type { ReactNode } from 'react';
import { SiteFooter } from './site-footer';
import { SiteHeader, type SiteHeaderVariant } from './site-header';

// Shell pentru paginile publice (parteneri, inspiratie, ghid schita, legale):
// headerul comun auth-aware + continutul paginii + footerul (C2).
// `header="quiet"`: sigla, limba si intrarea in cont, fara meniu si fara „Cere oferte” (pagina unei firme, /f/[slug]).
// `studio`: pagina Studio 3D are nevoie de toata latimea.
export function PublicShell({
  children,
  studio = false,
  header = 'auto',
}: {
  children: ReactNode;
  studio?: boolean;
  header?: SiteHeaderVariant;
}) {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader variant={header} />
      <main className={studio ? 'mx-auto w-full flex-1 px-2 py-3 sm:px-4' : 'mx-auto w-full max-w-6xl flex-1 animate-pageIn px-4 py-8 sm:px-6'}>
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}
