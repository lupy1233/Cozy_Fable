import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import ro from '../messages/ro.json';
import { useAcceptQuote, useDeclineQuote, useRequestChange, useRequestExtension, useRespondConsultationInvite } from './use-quotes';

vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  api: vi.fn(),
}));

// Raspunsul serverului e oferta adusa la zi: pagina il arata pe loc, nu dupa recitire (care poate intarzia sau pica)
describe('raspunsul la o actiune a clientului intra pe loc in datele paginii', () => {
  afterEach(() => void vi.mocked(api).mockReset());
  const offer = (id: string, status: string) => ({ id, requestId: 'r1', status });
  function setup() {
    const client = new QueryClient();
    client.setQueryData(['auth', 'me'], { id: 'u1' });
    client.setQueryData(['quotes', 'request', 'r1'], [offer('a', 'SENT'), offer('b', 'SENT'), offer('c', 'EXPIRED'), offer('d', 'DECLINED'), offer('e', 'WITHDRAWN')]);
    client.setQueryData(['request', 'r1'], { id: 'r1', status: 'NEGOTIATION', title: 'Bucătărie' });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      </NextIntlClientProvider>
    );
    const statuses = () => (client.getQueryData(['quotes', 'request', 'r1']) as { status: string }[]).map((q) => q.status);
    return { client, wrapper, statuses };
  }

  it('acceptarea: oferta aleasa, celelalte inchise si cererea devenita comanda, o singura data', async () => {
    const { client, wrapper, statuses } = setup();
    const answer = { ...offer('b', 'ACCEPTED'), acceptedVersionId: 'v1' };
    vi.mocked(api).mockResolvedValue(answer as never);
    // ce vede pagina la fiecare schimbare: lista si cererea, impreuna
    const seen: string[] = [];
    const queryFn = () => new Promise<never>(() => {});
    renderHook(() => {
      const list = useQuery<{ status: string }[]>({ queryKey: ['quotes', 'request', 'r1'], queryFn, enabled: false });
      const request = useQuery<{ status: string }>({ queryKey: ['request', 'r1'], queryFn, enabled: false });
      seen.push(`${request.data?.status} ${list.data?.map((q) => q.status).join()}`);
    }, { wrapper });
    const accept = renderHook(() => useAcceptQuote(), { wrapper });
    act(() => accept.result.current.mutate({ quoteId: 'b', quoteVersionId: 'v1' }));
    // waitFor, nu act: ca in browser, React poate desena intre doua anunturi
    await waitFor(() => expect(seen.at(-1)).toMatch(/^ACCEPTED/));
    expect(statuses()).toEqual(['SUPERSEDED', 'ACCEPTED', 'SUPERSEDED', 'DECLINED', 'WITHDRAWN']);
    expect(client.getQueryData(['request', 'r1'])).toEqual({ id: 'r1', status: 'ACCEPTED', title: 'Bucătărie' });
    expect(new Set(seen)).toEqual(new Set(['NEGOTIATION SENT,SENT,EXPIRED,DECLINED,WITHDRAWN', 'ACCEPTED SUPERSEDED,ACCEPTED,SUPERSEDED,DECLINED,WITHDRAWN']));
    // si tot se reciteste
    for (const key of [['request', 'r1'], ['quotes', 'request', 'r1']]) expect(client.getQueryState(key)?.isInvalidated, key.join(' ')).toBe(true);
  });

  it.each([
    ['refuzul', 'DECLINED', () => useDeclineQuote(), { quoteId: 'b' }],
    ['cererea de prelungire', 'EXPIRED', () => useRequestExtension(), 'b'],
    ['cererea de modificare', 'SENT', () => useRequestChange(), { quoteVersionId: 'v1', requestedText: 'Alt blat' }],
    ['raspunsul la invitatie', 'SENT', () => useRespondConsultationInvite(), { inviteId: 'i1', accept: true }],
  ] as const)('%s: oferta lui, restul neatins', async (_name, status, useAction, input) => {
    const { client, wrapper } = setup();
    const answer = { ...offer('b', status), adusaLaZi: true };
    vi.mocked(api).mockResolvedValue(answer as never);
    const before = client.getQueryData<unknown[]>(['quotes', 'request', 'r1'])!;
    const hook = renderHook(() => useAction() as { mutateAsync: (i: unknown) => Promise<unknown> }, { wrapper });
    await act(async () => void (await hook.result.current.mutateAsync(input)));
    expect(client.getQueryData(['quotes', 'request', 'r1'])).toEqual([before[0], answer, ...before.slice(2)]);
    expect(client.getQueryData(['request', 'r1'])).toMatchObject({ status: 'NEGOTIATION' });
    expect(client.getQueryState(['quotes', 'request', 'r1'])?.isInvalidated).toBe(true);
  });

  it('ce nu era in memorie nu se inventeaza', async () => {
    const { client, wrapper } = setup();
    vi.mocked(api).mockResolvedValue({ id: 'z', requestId: 'r9', status: 'ACCEPTED' } as never);
    const accept = renderHook(() => useAcceptQuote(), { wrapper });
    await act(async () => void (await accept.result.current.mutateAsync({ quoteId: 'z', quoteVersionId: 'v1' })));
    expect(client.getQueryData(['quotes', 'request', 'r9'])).toBeUndefined();
    expect(client.getQueryData(['request', 'r9'])).toBeUndefined();
  });
});

describe('useDeclineQuote', () => {
  it('oferta refuzata: firma nu mai lucreaza la cerere, deci pleaca de pe pagina si intrebarea ei', async () => {
    vi.mocked(api).mockResolvedValue({ id: 'o1', status: 'DECLINED' } as never);
    const client = new QueryClient();
    const keys = [
      ['lifecycle', 'clarifications', 'request', 'r1'],
      ['quotes', 'request', 'r1'],
      ['request', 'r1', 'visibility'],
      ['requests', 'dashboard-stats'],
      ['chat', 'threads', 'client'],
    ];
    for (const key of keys) client.setQueryData(key, {});
    // cheia de idempotenta e legata de cont
    client.setQueryData(['auth', 'me'], { id: 'u1' });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      </NextIntlClientProvider>
    );
    const decline = renderHook(() => useDeclineQuote(), { wrapper });
    await act(async () => void (await decline.result.current.mutateAsync({ quoteId: 'o1' })));
    expect(vi.mocked(api).mock.calls[0][0]).toBe('/client/quotes/o1/decline');
    for (const key of keys) expect(client.getQueryState(key)?.isInvalidated, key.join(' ')).toBe(true);
  });
});
