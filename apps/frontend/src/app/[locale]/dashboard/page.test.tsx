import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ro from '../../../messages/ro.json';
import DashboardPage from './page';

// /dashboard serveste trei roluri: clientul are „Acasă”, firma consola ei, adminul doar cardul contului.
const state = vi.hoisted(() => ({ me: {} as Record<string, unknown>, role: null as string | null, toLogin: vi.fn() }));
vi.mock('@/hooks/use-auth', () => ({ useMe: () => state.me, useSessionRole: () => ({ role: state.role }) }));
vi.mock('@/lib/use-login-redirect', () => ({ useLoginRedirect: () => state.toLogin }));
vi.mock('@/i18n/routing', () => ({ Link: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a> }));
vi.mock('../_firm/firm-area', () => ({ FirmArea: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock('./_components/client-home', () => ({ ClientHome: () => <p>acasa client</p>, ClientHomeLoading: () => <p>acasa se incarca</p> }));
vi.mock('./_components/firm-dashboard', () => ({ FirmDashboard: () => <p>panoul firmei</p> }));
vi.mock('./_components/firm-dashboard-loading', () => ({ FirmDashboardLoading: () => <p>panoul se incarca</p> }));

const show = () =>
  render(
    <NextIntlClientProvider locale="ro" messages={ro}>
      <DashboardPage />
    </NextIntlClientProvider>,
  );
const user = (role: string) => ({ data: { id: 'u1', role, name: 'Ana Popa', email: 'ana@demo.ro' }, isPending: false, isError: false });

beforeEach(() => {
  state.toLogin = vi.fn();
  state.role = null;
});

describe('/dashboard', () => {
  it.each([
    ['CLIENT', 'acasa client'],
    ['COMPANY_USER', 'panoul firmei'],
  ])('%s are pagina lui', async (role, text) => {
    state.me = user(role);
    show();
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.queryByText(ro.Dashboard.account.title)).toBeNull();
  });

  it('adminul: salutul si cardul contului, ca pana acum', () => {
    state.me = user('ADMIN');
    show();
    expect(screen.getByRole('heading', { level: 1, name: 'Bună, Ana' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: ro.Dashboard.account.title })).toHaveTextContent('ana@demo.ro');
    expect(screen.getByText(ro.Auth.role.ADMIN)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: ro.Nav.changePassword })).toHaveAttribute('href', '/change-password');
  });

  it('cat se afla cine e: forma paginii care urmeaza; fara sesiune → login', () => {
    state.me = { isPending: true };
    state.role = 'CLIENT';
    const { unmount } = show();
    expect(screen.getByText('acasa se incarca')).toBeInTheDocument();
    unmount();
    state.role = 'COMPANY_USER';
    show();
    expect(screen.getByText('panoul se incarca')).toBeInTheDocument();
    expect(state.toLogin).not.toHaveBeenCalled();
    state.me = { isError: true };
    show();
    expect(state.toLogin).toHaveBeenCalled();
  });
});
