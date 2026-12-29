import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ro from '../../../messages/ro.json';
import { AccountMenu } from './account-menu';

const logoutMutate = vi.fn();
const useMyCompany = vi.fn();
const draft = vi.hoisted(() => ({ unpublished: false }));

vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href, className }: { children: React.ReactNode; href: string; className?: string }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

vi.mock('@/hooks/use-auth', () => ({
  useMe: () => ({
    data: { id: 'u1', name: 'Ion Popescu', email: 'ion@firma.ro', role: 'COMPANY_USER' },
  }),
  useLogout: () => ({ mutate: logoutMutate, isPending: false }),
}));

vi.mock('@/hooks/use-company', () => ({
  useMyCompany: (enabled?: boolean) => useMyCompany(enabled),
}));

vi.mock('@/lib/session-cleanup', () => ({
  hasUnpublishedLocalDraft: () => draft.unpublished,
}));

function renderMenu(role: 'CLIENT' | 'COMPANY_USER' | 'ADMIN') {
  return render(
    <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
      <AccountMenu role={role} />
    </NextIntlClientProvider>,
  );
}

describe('AccountMenu', () => {
  beforeEach(() => {
    logoutMutate.mockReset();
    useMyCompany.mockReset();
    draft.unpublished = false;
  });

  it('firma: arata numele, emailul, numele firmei si rolul', async () => {
    useMyCompany.mockReturnValue({ data: { name: 'A Mobila Premium' } });
    renderMenu('COMPANY_USER');
    await userEvent.click(screen.getByRole('button', { name: 'Meniul contului' }));

    // numele apare si pe butonul meniului (design 2026-11), si in panou
    expect((await screen.findAllByText('Ion Popescu')).length).toBeGreaterThan(0);
    expect(screen.getByText('ion@firma.ro')).toBeInTheDocument();
    expect(screen.getAllByText('A Mobila Premium').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Utilizator firmă').length).toBeGreaterThan(0);
    expect(useMyCompany).toHaveBeenCalledWith(true);
  });

  it('client: useMyCompany e dezactivat si nu exista rand de firma', async () => {
    useMyCompany.mockReturnValue({ data: { name: 'A Mobila Premium' } });
    renderMenu('CLIENT');
    await userEvent.click(screen.getByRole('button', { name: 'Meniul contului' }));

    // numele apare si pe butonul meniului (design 2026-11), si in panou
    expect((await screen.findAllByText('Ion Popescu')).length).toBeGreaterThan(0);
    expect(useMyCompany).toHaveBeenCalledWith(false);
    expect(screen.queryByText('A Mobila Premium')).toBeNull();
  });

  it('Deconectare apeleaza logout.mutate', async () => {
    useMyCompany.mockReturnValue({ data: undefined });
    renderMenu('ADMIN');
    await userEvent.click(screen.getByRole('button', { name: 'Meniul contului' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Deconectare' }));
    expect(logoutMutate).toHaveBeenCalledTimes(1);
  });

  // F17: deconectarea sterge cererea nepublicata din browser, deci intreaba intai, in aplicatie (nu confirm())
  describe('cu o cerere nepublicata in browser', () => {
    const openQuestion = async () => {
      draft.unpublished = true;
      useMyCompany.mockReturnValue({ data: undefined });
      const native = vi.spyOn(window, 'confirm').mockReturnValue(false);
      renderMenu('CLIENT');
      await userEvent.click(screen.getByRole('button', { name: 'Meniul contului' }));
      await userEvent.click(await screen.findByRole('menuitem', { name: 'Deconectare' }));
      const dialog = await screen.findByRole('dialog', { name: 'Te deconectezi?' });
      expect(native).not.toHaveBeenCalled();
      expect(logoutMutate).not.toHaveBeenCalled();
      return dialog;
    };

    it('„Renunță” lasa omul conectat, pagina raspunde din nou la apasari si focusul revine pe meniu', async () => {
      const dialog = await openQuestion();
      expect(dialog).toHaveTextContent('se șterge de pe acest dispozitiv');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Renunță' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(logoutMutate).not.toHaveBeenCalled();
      expect(document.body.style.pointerEvents).not.toBe('none');
      await waitFor(() => expect(screen.getByRole('button', { name: 'Meniul contului' })).toHaveFocus());
    });

    it('„Deconectare” confirma', async () => {
      const dialog = await openQuestion();
      await userEvent.click(within(dialog).getByRole('button', { name: 'Deconectare' }));
      expect(logoutMutate).toHaveBeenCalledTimes(1);
    });
  });
});
