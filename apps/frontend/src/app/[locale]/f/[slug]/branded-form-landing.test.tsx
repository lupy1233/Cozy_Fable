import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api';
import { DRAFT_TOKEN_KEY } from '@/lib/session-cleanup';
import ro from '../../../../messages/ro.json';
import { BrandedFormLanding, readableTextOn } from './branded-form-landing';

// PL-3: pagina /f/<slug> — acelasi mesaj pentru orice formular indisponibil; „prin Cozy Home” mereu; ciorna din
// browser se leaga de firma (sau una noua cand tokenul vechi nu mai e ciorna), apoi formularul obisnuit.
const state: { data: unknown; isPending: boolean } = { data: undefined, isPending: false };
const attachAsync = vi.fn();
const createAsync = vi.fn();
const push = vi.fn();
vi.mock('@/hooks/use-branded-form', () => ({
  usePublicBrandedForm: () => state,
  useAttachBrandedForm: () => ({ mutateAsync: attachAsync }),
}));
vi.mock('@/hooks/use-requests', () => ({ useCreateDraft: () => ({ mutateAsync: createAsync }) }));
const session: { role: string | null } = { role: null };
vi.mock('@/hooks/use-auth', () => ({ useSessionRole: () => ({ role: session.role }) }));
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
  useRouter: () => ({ push }),
}));
vi.mock('../../_components/public-shell', () => ({ PublicShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));

const b = ro.BrandedForm;
const live = {
  available: true, slug: 'mobila-proba', companyName: 'Firma de probă', primaryColor: '#f5e6c8',
  title: { ro: null, en: 'Custom furniture' }, welcome: { ro: 'Bine ați venit!', en: null }, logoUrl: null,
};

function renderPage() {
  return render(
    <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
      <BrandedFormLanding slug="mobila-proba" />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  state.data = undefined;
  state.isPending = false;
  session.role = null;
});

describe('/f/<slug>', () => {
  it('indisponibil: mesajul general si linkul spre cozyhome.ro, fara numele firmei', () => {
    state.data = { available: false };
    renderPage();
    expect(screen.getByRole('heading', { name: b.unavailable.title })).toBeTruthy();
    expect(screen.getByRole('link', { name: b.unavailable.home }).getAttribute('href')).toBe('/');
    expect(screen.queryByRole('button', { name: new RegExp(b.start) })).toBeNull();
  });

  it('disponibil: firma, „prin Cozy Home”, titlul in cealalta limba cand lipseste in romana', () => {
    state.data = live;
    renderPage();
    expect(screen.getByText('Firma de probă')).toBeTruthy();
    expect(screen.getByText(b.via)).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Custom furniture' })).toBeTruthy();
    expect(screen.getByText('Bine ați venit!')).toBeTruthy();
    expect(screen.getByText(b.points.onlyFirm.replace('{company}', 'Firma de probă'))).toBeTruthy();
  });

  // clientul conectat publica din contul lui; firma si adminul vad pagina asa cum o vede un client nou
  it.each([[null, true], ['CLIENT', false], ['COMPANY_USER', true], ['ADMIN', true]])('rol %s: „iti faci cont la final” = %s', (role, shown) => {
    state.data = live;
    session.role = role;
    renderPage();
    expect(screen.queryAllByText(b.points.account)).toHaveLength(shown ? 1 : 0);
    expect(screen.getByText(b.points.free)).toBeTruthy();
  });

  it('pornirea leaga ciorna existenta de firma si deschide formularul', async () => {
    state.data = live;
    localStorage.setItem(DRAFT_TOKEN_KEY, 'tok-vechi');
    attachAsync.mockResolvedValue({});
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: new RegExp(b.start) }));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/requests/new'));
    expect(attachAsync).toHaveBeenCalledWith({ token: 'tok-vechi', slug: 'mobila-proba' });
    expect(createAsync).not.toHaveBeenCalled();
  });

  it('tokenul vechi nu mai e o ciorna → ciorna noua, legata de firma', async () => {
    state.data = live;
    localStorage.setItem(DRAFT_TOKEN_KEY, 'tok-mort');
    attachAsync.mockRejectedValueOnce(new ApiError('DRAFT_TOKEN_INVALID', 404, 'x')).mockResolvedValueOnce({});
    createAsync.mockResolvedValue({ id: 'r1', draftToken: 'tok-nou' });
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: new RegExp(b.start) }));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/requests/new'));
    expect(attachAsync).toHaveBeenLastCalledWith({ token: 'tok-nou', slug: 'mobila-proba' });
    expect(localStorage.getItem(DRAFT_TOKEN_KEY)).toBe('tok-nou');
  });

  it('formularul oprit intre timp → mesaj, fara navigare', async () => {
    state.data = live;
    createAsync.mockResolvedValue({ id: 'r1', draftToken: 'tok' });
    attachAsync.mockRejectedValue(new ApiError('BRANDED_FORM_UNAVAILABLE', 409, 'x'));
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: new RegExp(b.start) }));
    expect(await screen.findByText(b.apiErrors.BRANDED_FORM_UNAVAILABLE)).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
  });

  it('textul butonului are contrast pe culoarea firmei', () => {
    expect(readableTextOn('#f5e6c8')).toBe('#000000');
    expect(readableTextOn('#1f2a44')).toBe('#ffffff');
  });
});
