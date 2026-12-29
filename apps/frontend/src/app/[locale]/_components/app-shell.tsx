import type { ReactNode } from 'react';
import { AccountFooter } from './account-footer';
import { AppHeader } from './app-header';

// AppShell — header + container standard pentru zonele client/firma, plus subsolul pe un rand al clientului.
export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 animate-pageIn px-4 py-8 sm:px-6">{children}</main>
      <AccountFooter />
    </div>
  );
}
