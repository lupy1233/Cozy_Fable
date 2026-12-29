import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api';
import en from '../../../messages/en.json';
import { LegalAcceptanceGate } from './legal-acceptance-gate';

// E-admin-platform-2: dialogul blocant apare doar cand needsLegalAcceptance=true si nu pe /terms, /privacy.
const state = vi.hoisted(() => ({ user: null as unknown, pathname: '/dashboard', error: null as unknown }));

vi.mock('@/hooks/use-auth', () => ({
  useMe: () => ({ data: state.user }),
  useLogout: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock('@/hooks/use-legal', () => ({
  useAcceptLegal: () => ({ mutate: vi.fn(), isPending: false, error: state.error }),
}));
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
  usePathname: () => state.pathname,
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

function renderGate() {
  return render(
    <NextIntlClientProvider locale="en" messages={en}>
      <LegalAcceptanceGate />
    </NextIntlClientProvider>,
  );
}

describe('LegalAcceptanceGate', () => {
  beforeEach(() => {
    state.user = { id: 'u1', role: 'CLIENT', needsLegalAcceptance: true };
    state.pathname = '/dashboard';
    state.error = null;
  });

  it('afiseaza dialogul blocant fara buton de inchidere cand versiunea e depasita', () => {
    renderGate();
    expect(screen.getByRole('dialog', { name: 'We have updated our Terms and Privacy Policy' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'I accept the Terms and acknowledge the Privacy Policy' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Log out' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();
  });

  it('nu apare cand userul a acceptat versiunea curenta sau nu e autentificat', () => {
    state.user = { id: 'u1', role: 'CLIENT', needsLegalAcceptance: false };
    const { unmount } = renderGate();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    unmount();
    state.user = undefined;
    renderGate();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('nu apare pe paginile juridice (Termeni, Termeni pentru firme, Politici, Reguli pentru firme)', () => {
    for (const pathname of ['/terms', '/terms/firms', '/privacy', '/cookies', '/firm-rules']) {
      state.pathname = pathname;
      const { unmount } = renderGate();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      unmount();
    }
  });

  it('apare pe o pagina care doar incepe la fel ca una juridica', () => {
    state.pathname = '/termsandmore';
    renderGate();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  // o pagina deschisa inaintea unei lansari: fara reincarcare, singura iesire ramanea deconectarea
  it('ofera reincarcarea cand versiunea trimisa e veche sau cand fisierul cu versiunile nu se mai incarca', () => {
    for (const [error, reload] of [
      [null, false],
      [new ApiError('LEGAL_VERSION_MISMATCH', 409, 'old'), true],
      [new Error('Loading chunk 1 failed'), true],
      [new ApiError('DATABASE_BUSY', 503, 'busy'), false],
    ] as const) {
      state.error = error;
      const { unmount } = renderGate();
      expect(screen.queryAllByRole('button', { name: 'Reload page' })).toHaveLength(reload ? 1 : 0);
      unmount();
    }
  });

  // 2026-12-04: documente separate pentru clienti si pentru firme
  it('clientul primeste linkul catre Termenii pentru clienti, fara Regulile pentru firme', () => {
    renderGate();
    expect(screen.getByRole('link', { name: 'Terms and Conditions' })).toHaveAttribute('href', '/terms');
    expect(screen.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/privacy');
    expect(screen.queryByRole('link', { name: 'Rules for firms' })).not.toBeInTheDocument();
  });

  it('firma primeste linkurile catre Termenii pentru firme si Regulile pentru firme', () => {
    state.user = { id: 'u2', role: 'COMPANY_USER', needsLegalAcceptance: true };
    renderGate();
    expect(screen.getByRole('link', { name: 'Terms and Conditions for companies' })).toHaveAttribute('href', '/terms/firms');
    expect(screen.getByRole('link', { name: 'Rules for firms' })).toHaveAttribute('href', '/firm-rules');
    expect(screen.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/privacy');
  });
});
