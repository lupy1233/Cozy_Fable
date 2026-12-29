import type { PartnerDto } from '@marketplace/shared';
import { configure, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ro from '@/messages/ro.json';
import PartnersPage from './page';

// Firmele partenere: numai fapte pe care le stim (loc, luna inscrierii, lucrari cu fotografie), fara note si fara cifre
// inventate; lista goala arata intentionata si spune ce se intampla cu o cerere.

// cand ruleaza mai multe suite deodata, prima randare trece de secunda cat asteapta testele de obicei
configure({ asyncUtilTimeout: 4000 });
const PATIENT = { timeout: 20_000 };

const T = ro.Partners;
/** butonul care deschide fotografiile: una singura sau mai multe */
const SEE = /^Vezi (fotografia|lucrările)/;
const partner = (over: Partial<PartnerDto> = {}): PartnerDto => ({
  id: 'c1',
  name: 'Firma de probă',
  county: 'Cluj',
  city: 'Cluj-Napoca',
  memberSince: '2026-04-10T00:00:00.000Z',
  rating: null,
  portfolio: [
    { title: 'Bucătărie albă', imageUrl: 'https://poze.test/1.jpg' },
    { title: 'Dressing', imageUrl: null },
  ],
  ...over,
});
const state = vi.hoisted(() => ({
  role: null as string | null,
  partners: { data: [] as unknown[] | undefined, isPending: false, isError: false, refetch: vi.fn() },
}));

vi.mock('@/hooks/use-auth', () => ({ useSessionRole: () => ({ role: state.role, user: null, pending: false }) }));
vi.mock('@/hooks/use-company', () => ({ usePartners: () => state.partners }));
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock('../_components/public-shell', () => ({ PublicShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));

const page = () => (
  <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
    <PartnersPage />
  </NextIntlClientProvider>
);
const show = () => render(page());

beforeEach(() => {
  state.role = null;
  state.partners = { data: [partner()], isPending: false, isError: false, refetch: vi.fn() };
});

describe('Firmele partenere', PATIENT, () => {
  it('cardul spune doar ce stim: locul, luna inscrierii si cate lucrari au fotografie', () => {
    show();
    const card = screen.getByRole('listitem', { name: 'Firma de probă' });
    expect(within(card).getByText('Cluj-Napoca, Cluj')).toBeInTheDocument();
    expect(within(card).getByText('Partener din aprilie 2026')).toBeInTheDocument();
    expect(within(card).getByText(T.verifiedPill)).toBeInTheDocument();
    // una singura are fotografie
    expect(within(card).getByRole('button', { name: 'Vezi fotografia' })).toBeInTheDocument();
    expect(within(card).queryByText(/Dressing/)).toBeNull();
    expect(card.textContent).not.toMatch(/\d[.,]\d|rating|not[aă] medie/i);
  });

  it('orasul si judetul cu acelasi nume apar o singura data', () => {
    state.partners.data = [partner({ city: 'București', county: 'București' })];
    show();
    expect(screen.getByText('București')).toBeInTheDocument();
  });

  it('lucrarile se deschid mari, cu numele firmei, fara buton care ar cere oferte doar de la ea', async () => {
    show();
    await userEvent.click(screen.getByRole('button', { name: SEE }));
    const dialog = await screen.findByRole('dialog', { name: 'Bucătărie albă' });
    expect(within(dialog).getByText('Firma de probă')).toBeInTheDocument();
    expect(within(dialog).queryByRole('link', { name: ro.Nav.createRequest })).toBeNull();
  });

  it('fereastra deschisa primeste linkurile noi ale pozelor, cand lista se reimprospateaza', async () => {
    const { rerender } = show();
    await userEvent.click(screen.getByRole('button', { name: SEE }));
    const big = within(await screen.findByRole('dialog', { name: 'Bucătărie albă' })).getByRole('img', { name: 'Bucătărie albă' });
    expect(big).toHaveAttribute('src', 'https://poze.test/1.jpg');
    state.partners = { ...state.partners, data: [partner({ portfolio: [{ title: 'Bucătărie albă', imageUrl: 'https://poze.test/1.jpg?nou' }] })] };
    rerender(page());
    // aceeasi poza, pe acelasi loc, nu una care intra din nou in scena
    expect(big).toBeInTheDocument();
    expect(big).toHaveAttribute('src', 'https://poze.test/1.jpg?nou');
  });

  it('firma fara poze o spune si nu are ce deschide', () => {
    state.partners.data = [partner({ portfolio: [] })];
    show();
    expect(screen.getByText(T.noPhotos)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: SEE })).toBeNull();
  });

  it('o fotografie care nu se incarca nu inseamna ca firma nu are poze', () => {
    const { container } = show();
    fireEvent.error(container.querySelector('img')!);
    expect(screen.queryByText(T.noPhotos)).toBeNull();
    expect(screen.getByText(ro.Inspiration.imageUnavailable)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Vezi fotografia' })).toBeInTheDocument();
  });

  it('judetul se alege doar cand sunt mai multe', async () => {
    state.partners.data = [partner(), partner({ id: 'c2', name: 'Altă firmă', city: 'Iași', county: 'Iași' })];
    show();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: T.county }), 'Iași');
    expect(screen.getAllByRole('button', { name: SEE })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 2, name: 'Altă firmă' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 2, name: 'Firma de probă' })).toBeNull();
  });

  it('lista goala: ce se intampla cu cererea, un singur buton, fara filtru si fara „ca acestea”', () => {
    state.partners.data = [];
    show();
    expect(screen.getByRole('heading', { level: 2, name: T.none.title })).toBeInTheDocument();
    expect(screen.getByText(T.none.body)).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: ro.Nav.createRequest })).toHaveLength(1);
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByText(T.clientCta.title)).toBeNull();
    expect(screen.getByRole('link', { name: T.firmCta.action })).toHaveAttribute('href', '/register?role=company');
  });

  it('firmele nu primesc nici indemnul la cerere, nici pe cel de inscriere', () => {
    state.role = 'COMPANY_USER';
    state.partners.data = [];
    show();
    expect(screen.getByText(T.none.bodyShort)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: ro.Nav.createRequest })).toBeNull();
    expect(screen.queryByRole('link', { name: T.firmCta.action })).toBeNull();
  });

  it('o reimprospatare care nu reuseste lasa lista pe ecran', () => {
    state.partners = { ...state.partners, isError: true };
    show();
    expect(screen.getByRole('heading', { level: 2, name: 'Firma de probă' })).toBeInTheDocument();
    expect(screen.queryByText(T.loadError)).toBeNull();
  });

  it('eroarea de incarcare nu spune ca lista e goala', async () => {
    state.partners = { ...state.partners, data: undefined, isError: true };
    show();
    expect(screen.getByText(T.loadError)).toBeInTheDocument();
    expect(screen.queryByText(T.none.title)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: ro.Common.loadState.retry }));
    expect(state.partners.refetch).toHaveBeenCalled();
  });
});
