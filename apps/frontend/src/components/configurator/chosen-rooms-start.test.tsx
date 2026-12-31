import type { ReactNode } from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import ro from '@/messages/ro.json';
import { useChosenRooms } from '@/stores/chosen-rooms';
import { useConfiguratorStore } from '@/stores/configurator-store';
import { ConfiguratorWizard } from './configurator-wizard';
import { StartModeStep } from './start-mode-step';

// Camerele alese pe prima pagina (casa) nu se pierd: formularul le spune de la primul ecran, iar daca exista deja o cerere
// inceputa, „Începe o cerere nouă” le pune in cea noua.
vi.mock('@/i18n/routing', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  Link: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a>,
}));
vi.mock('@/hooks/use-auth', () => ({
  useMe: () => ({ data: undefined }),
  useLogout: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock('./details-step', () => ({ DetailsStep: () => null }));
vi.mock('./review-step', () => ({ ReviewStep: () => null }));
vi.mock('./room-cart-step', () => ({ RoomCartStep: () => <div>Coșul</div> }));
vi.mock('./cart-basket', () => ({ CartBasket: () => null }));
vi.mock('./room-flow-runner', () => ({ RoomFlowRunner: () => null }));
vi.mock('./uploads-step', () => ({ UploadsStep: () => null }));

const response = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
const inTheRequest = () => useConfiguratorStore.getState().roomInstances.map((r) => r.roomType);

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  useConfiguratorStore.getState().reset();
  useChosenRooms.setState({ rooms: [] });
  vi.stubGlobal('scrollTo', vi.fn());
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('randul „Ai ales” de pe primul ecran al formularului', () => {
  const start = (locale: 'ro' | 'en') =>
    render(
      <NextIntlClientProvider locale={locale} messages={locale === 'ro' ? ro : en}>
        <StartModeStep value={null} onPick={vi.fn()} />
      </NextIntlClientProvider>,
    );

  it('numeste camerele, fiecare o data, cu numele scurt', () => {
    for (const room of ['KITCHEN', 'BEDROOM', 'BEDROOM', 'HALLWAY'] as const) useConfiguratorStore.getState().addRoom(room);
    start('ro');
    expect(screen.getByText(/^Ai ales:/).textContent).toBe('Ai ales: bucătărie, dormitor, hol.');
  });

  it('EN', () => {
    useConfiguratorStore.getState().addRoom('KITCHEN');
    start('en');
    expect(screen.getByText('You chose: kitchen.')).toBeInTheDocument();
  });

  it('fara camere nu apare', () => {
    start('ro');
    expect(screen.queryByText(/Ai ales/)).toBeNull();
  });
});

describe('exista deja o cerere inceputa', () => {
  const open = async () => {
    localStorage.setItem('mm_draft_token', 'veche');
    useConfiguratorStore.getState().setStartMode('STANDARD');
    useConfiguratorStore.getState().addRoom('BATHROOM');
    useConfiguratorStore.getState().setPhase('cart');
    useChosenRooms.setState({ rooms: ['KITCHEN', 'HALLWAY'] });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url, init) => response(init?.method === 'POST' ? { draftToken: 'noua' } : { id: 'draft', attachments: [], configuratorState: null })),
    );
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
        <NextIntlClientProvider locale="ro" messages={ro}>
          <ConfiguratorWizard />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );
    await screen.findByText(ro.Configurator.resume.title);
  };

  it('„Începe o cerere nouă”: cererea noua porneste cu camerele alese pe prima pagina, o singura data', async () => {
    await open();
    await userEvent.click(screen.getByRole('button', { name: ro.Configurator.resume.startFresh }));
    expect(await screen.findByText('Ai ales: bucătărie, hol.')).toBeInTheDocument();
    expect(inTheRequest()).toEqual(['KITCHEN', 'HALLWAY']);
    expect(useChosenRooms.getState().rooms).toEqual([]);
    await waitFor(() => expect(localStorage.getItem('mm_draft_token')).toBe('noua'));
  });

  it('„Continuă”: cererea veche ramane cum era, iar camerele alese asteapta in memoria paginii', async () => {
    await open();
    await userEvent.click(screen.getByRole('button', { name: ro.Configurator.resume.continue }));
    await waitFor(() => expect(screen.queryByText(ro.Configurator.resume.title)).toBeNull());
    expect(inTheRequest()).toEqual(['BATHROOM']);
    expect(useChosenRooms.getState().rooms).toEqual(['KITCHEN', 'HALLWAY']);
  });
});
