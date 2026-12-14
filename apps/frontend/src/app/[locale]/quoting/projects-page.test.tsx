import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import en from '../../../messages/en.json';
import ro from '../../../messages/ro.json';

// Sprintul 18b (D-OR-37): pagina proiectelor — avertismentul la titlul proiectului nou; numele clientului nu mai apare in lista
vi.mock('@/lib/require-auth', () => ({ useRequireAuth: () => ({ status: 'ok' }), RoleOnlyScreen: () => null }));
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href, ...rest }: { children: ReactNode; href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('@/hooks/use-quoting-onboarding', () => ({ useOnboardingStatus: () => ({ data: null }) }));
vi.mock('./_components/settings-shell', () => ({ QuotingNav: () => null }));
vi.mock('@/hooks/use-quoting', () => ({
  useQuotingAccess: () => ({ isPending: false, error: null, refetch: vi.fn(), data: { mode: 'FULL', permissions: { manageCatalog: false } } }),
  useCreateQuotingProject: () => ({ mutate: vi.fn(), isPending: false, error: null }),
  useQuotingProjects: () => ({
    isPending: false,
    error: null,
    refetch: vi.fn(),
    data: {
      items: [
        // un raspuns vechi (cache, server de dinainte de 18b) cu „client”: nu ajunge pe ecran
        { id: 'p1', number: 'OF-2026-0001', legacyNumber: null, title: 'Bucătărie în L', status: 'DRAFT', client: { name: 'Client SANTINELA' }, recipeSet: 'v2', draftRevision: 1, updatedAt: '2026-12-14T10:00:00Z', createdAt: '2026-12-14T10:00:00Z' },
      ],
      total: 1,
      page: 1,
      pageSize: 25,
    },
  }),
}));

import QuotingProjectsPage from './page';

function show(messages = ro, locale = 'ro') {
  render(
    <NextIntlClientProvider locale={locale} messages={messages} timeZone="Europe/Bucharest">
      <QuotingProjectsPage />
    </NextIntlClientProvider>,
  );
}

describe('pagina proiectelor — D-OR-37', () => {
  it('RO: avertismentul sub titlul proiectului nou, legat de camp; numele clientului nu apare in lista', () => {
    show();
    const warn = screen.getByTestId('no-client-data');
    expect(warn).toHaveTextContent('Nu scrie aici datele clientului (nume, telefon, e-mail, adresă)');
    expect(screen.getByRole('textbox')).toHaveAttribute('aria-describedby', warn.id);
    expect(screen.getByText('Bucătărie în L')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('SANTINELA');
  });

  it('EN: the warning exists', () => {
    show(en, 'en');
    expect(screen.getByTestId('no-client-data')).toHaveTextContent("Do not write the client's details here");
  });
});
