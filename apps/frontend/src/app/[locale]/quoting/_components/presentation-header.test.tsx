import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { QuotingDraft } from '@marketplace/shared';
import ro from '../../../../messages/ro.json';
import { PresentationView } from './presentation';

// OR-4 2b — modul de prezentare primeste antetul firmei din aceleasi date ca oferta PDF (GET /quoting/document-header)

vi.mock('@/i18n/routing', () => ({ Link: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a> }));
let header: unknown;
vi.mock('@/hooks/use-quoting-documents', () => ({ useDocumentHeader: () => ({ data: header }) }));

const draft = { camere: [], corpuri: [], extra: [], ajustari: {} } as unknown as QuotingDraft;
const show = () =>
  render(
    <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
      <PresentationView title="Bucătărie" clientName="Client de probă" today="2026-12-10" draft={draft} views={new Map()} totals={undefined} current onExit={() => {}} />
    </NextIntlClientProvider>,
  );

describe('PresentationView, antetul firmei', () => {
  it('arata numele firmei, sloganul si contactul din regulile documentului', () => {
    header = { companyName: 'Atelier de probă', slogan: 'Mobilă pe măsură', phone: '0700 000 000', email: 'contact@example.test', address: '', validityDays: 30 };
    show();
    const box = screen.getByTestId('presentation-company');
    expect(box).toHaveTextContent('Atelier de probă');
    expect(box).toHaveTextContent('Mobilă pe măsură');
    expect(box).toHaveTextContent('0700 000 000 · contact@example.test');
  });

  it('OR-4 2d: cu logo, imaginea apare langa nume; o adresa care nu se mai incarca (expirata) ascunde imaginea', () => {
    header = { companyName: 'Atelier de probă', slogan: null, phone: null, email: null, address: null, validityDays: 30, logoUrl: 'https://storage.example.test/logo.png?sig=x' };
    show();
    const img = screen.getByTestId('presentation-logo');
    expect(img).toHaveAttribute('src', 'https://storage.example.test/logo.png?sig=x');
    fireEvent.error(img);
    expect(screen.queryByTestId('presentation-logo')).not.toBeInTheDocument();
    expect(screen.getByTestId('presentation-company')).toHaveTextContent('Atelier de probă');
  });

  it('fara logo: fara imagine', () => {
    header = { companyName: 'Atelier de probă', slogan: null, phone: null, email: null, address: null, validityDays: 30, logoUrl: null };
    show();
    expect(screen.queryByTestId('presentation-logo')).not.toBeInTheDocument();
  });

  it('fara antet (inca se incarca sau eroare): prezentarea merge fara el', () => {
    header = undefined;
    show();
    expect(screen.queryByTestId('presentation-company')).not.toBeInTheDocument();
    expect(screen.getByTestId('presentation-title')).toHaveTextContent('Bucătărie');
  });
});
