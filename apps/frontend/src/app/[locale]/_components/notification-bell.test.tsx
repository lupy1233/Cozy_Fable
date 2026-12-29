import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { CONTACT_MASK_TOKEN } from '@marketplace/shared';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ro from '../../../messages/ro.json';
import { NotificationBell } from './notification-bell';

// F18: panoul spune ca se incarca sau ca nu s-a putut incarca; cele citite raman lizibile
const push = vi.fn();
const apiMock = vi.fn();
vi.mock('@/i18n/routing', () => ({ useRouter: () => ({ push }) }));
vi.mock('@/hooks/use-socket', () => ({ useRealtimeSync: () => undefined }));
vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return { ...actual, api: (...args: unknown[]) => apiMock(...args) };
});

const never = new Promise(() => {});
const NEW_OFFER = { id: 'n1', type: 'quote.created', read: false, createdAt: new Date().toISOString(), payload: { companyName: 'Firma A', requestTitle: 'Dormitor', requestId: 'r1' } };
const OLD_MESSAGE = { ...NEW_OFFER, id: 'n2', type: 'message.created', read: true };
let answers: Record<string, () => unknown>;

function openBell() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
        <NotificationBell />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: /^Notificări/ }));
  return screen.findByRole('dialog', { name: 'Notificări' });
}

describe('NotificationBell', () => {
  beforeEach(() => {
    push.mockReset();
    answers = {
      '/auth/me': () => Promise.resolve({ user: { id: 'c1', role: 'CLIENT', name: 'Ana', email: 'a@example.test' } }),
      '/notifications': () => Promise.resolve([NEW_OFFER, OLD_MESSAGE]),
      '/notifications/unread-count': () => Promise.resolve({ unread: 1 }),
      '/notifications/email-preference': () => Promise.resolve({ enabled: true }),
    };
    apiMock.mockReset();
    apiMock.mockImplementation((path: string) => answers[path]?.() ?? Promise.resolve(undefined));
  });

  it('cat se incarca: randuri goale, cu mesaj pentru cititorul de ecran', async () => {
    answers['/notifications'] = () => never;
    const panel = await openBell();
    expect(within(panel).getByRole('status')).toHaveTextContent('Se încarcă…');
    expect(within(panel).queryByText('Nicio notificare.')).toBeNull();
  });

  it('eroare: mesaj si „Reîncearcă”, care chiar cere din nou', async () => {
    answers['/notifications'] = () => Promise.reject(new Error('retea'));
    const panel = await openBell();
    expect(await within(panel).findByRole('alert')).toHaveTextContent('Nu am putut încărca notificările.');
    answers['/notifications'] = () => Promise.resolve([NEW_OFFER]);
    fireEvent.click(within(panel).getByRole('button', { name: 'Reîncearcă' }));
    expect(await within(panel).findByText('Ofertă nouă')).toBeInTheDocument();
    expect(within(panel).queryByRole('alert')).toBeNull();
  });

  it('fara notificari', async () => {
    answers['/notifications'] = () => Promise.resolve([]);
    expect(await within(await openBell()).findByText('Nicio notificare.')).toBeInTheDocument();
  });

  it('necitita se deosebeste si pentru cititorul de ecran; cea citita nu e stearsa cu opacitate', async () => {
    const panel = await openBell();
    const fresh = await within(panel).findByRole('button', { name: /Ofertă nouă/ });
    const old = within(panel).getByRole('button', { name: /Mesaj nou/ });
    expect(fresh).toHaveTextContent('Necitită');
    expect(old).not.toHaveTextContent('Necitită');
    expect(old.className).not.toMatch(/opacity/);
    // numele butonului din antet spune cate sunt necitite
    await waitFor(() => expect(screen.getByRole('button', { name: 'Notificări, una necitită', hidden: true })).toBeInTheDocument());
  });

  it('un contact ascuns din titlul cererii se vede ca „…”, nu ca semnul serverului', async () => {
    answers['/notifications'] = () => Promise.resolve([{ ...NEW_OFFER, payload: { ...NEW_OFFER.payload, requestTitle: `Dormitor ${CONTACT_MASK_TOKEN}` } }]);
    const fresh = await within(await openBell()).findByRole('button', { name: /Ofertă nouă/ });
    expect(fresh).toHaveTextContent('Firma A · Dormitor …');
    expect(fresh).not.toHaveTextContent(CONTACT_MASK_TOKEN);
  });

  it('apasarea o marcheaza citita si duce la cerere', async () => {
    const panel = await openBell();
    fireEvent.click(await within(panel).findByRole('button', { name: /Ofertă nouă/ }));
    expect(push).toHaveBeenCalledWith('/requests/r1/offers');
    await waitFor(() => expect(apiMock).toHaveBeenCalledWith('/notifications/n1/read', { method: 'POST' }));
  });

  it('e-mailurile se opresc din comutator', async () => {
    const panel = await openBell();
    const toggle = await within(panel).findByRole('switch', { name: 'Primește-le și pe email' });
    expect(toggle).toBeChecked();
    fireEvent.click(toggle);
    await waitFor(() =>
      expect(apiMock).toHaveBeenCalledWith('/notifications/email-preference', { method: 'PATCH', body: JSON.stringify({ enabled: false }) }),
    );
  });
});
