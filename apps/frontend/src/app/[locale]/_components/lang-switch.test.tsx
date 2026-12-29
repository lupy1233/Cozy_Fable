import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../../messages/en.json';
import ro from '../../../messages/ro.json';
import { LangSwitch } from './lang-switch';

// F11: schimbarea limbii pastreaza parametrii adresei
const state = vi.hoisted(() => ({ pathname: '/', replace: vi.fn() }));
vi.mock('@/i18n/routing', () => ({
  usePathname: () => state.pathname,
  useRouter: () => ({ replace: state.replace }),
}));

const open = (pathname: string, search = '', locale: 'ro' | 'en' = 'ro') => {
  state.pathname = pathname;
  window.history.replaceState(null, '', `/${locale}${pathname}${search}`);
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === 'ro' ? ro : en}>
      <LangSwitch />
    </NextIntlClientProvider>,
  );
};

describe('LangSwitch', () => {
  beforeEach(() => {
    state.replace.mockReset();
    document.cookie = 'NEXT_LOCALE=; path=/; max-age=0';
  });

  it.each([
    ['/register', '?role=company'],
    ['/login', '?redirect=%2Frequests%2Fnew'],
    ['/inspiration', '?type=KITCHEN'],
    ['/partners', ''],
  ])('%s%s ajunge la fel in engleza', (pathname, search) => {
    open(pathname, search);
    fireEvent.click(screen.getByRole('button', { name: 'Switch to English' }));
    expect(state.replace).toHaveBeenCalledWith(`${pathname}${search}`, { locale: 'en' });
    expect(document.cookie).toContain('NEXT_LOCALE=en');
  });

  it('parametrii se citesc la apasare, nu la deschidere', () => {
    open('/inspiration', '?type=KITCHEN');
    window.history.replaceState(null, '', '/ro/inspiration?type=BEDROOM');
    fireEvent.click(screen.getByRole('button', { name: 'Switch to English' }));
    expect(state.replace).toHaveBeenCalledWith('/inspiration?type=BEDROOM', { locale: 'en' });
  });

  it('linkul de resetare a parolei supravietuieste, desi pagina isi scoate tokenul din adresa; si la intoarcere', () => {
    const { unmount } = open('/reset-password', '?token=abc');
    window.history.replaceState(null, '', '/ro/reset-password'); // ce face pagina imediat dupa deschidere
    fireEvent.click(screen.getByRole('button', { name: 'Switch to English' }));
    expect(state.replace).toHaveBeenLastCalledWith('/reset-password?token=abc', { locale: 'en' });
    unmount();

    // navigarea lui Next schimba adresa abia dupa randare, deci noul buton n-o mai vede; tokenul e tinut minte
    open('/reset-password', '', 'en');
    fireEvent.click(screen.getByRole('button', { name: 'Schimbă în română' }));
    expect(state.replace).toHaveBeenLastCalledWith('/reset-password?token=abc', { locale: 'ro' });
  });

  it('tokenul nu ajunge pe alta pagina', () => {
    open('/login');
    fireEvent.click(screen.getByRole('button', { name: 'Switch to English' }));
    expect(state.replace).toHaveBeenLastCalledWith('/login', { locale: 'en' });
  });
});
