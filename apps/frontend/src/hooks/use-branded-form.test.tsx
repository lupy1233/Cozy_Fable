import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { useSendToMarketplace } from './use-branded-form';

vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  api: vi.fn(),
}));

describe('useSendToMarketplace', () => {
  it('trimisa la toate firmele: „Cine vede cererea” nu mai numeste firma, iar „acasă” si lista se citesc din nou', async () => {
    vi.mocked(api).mockResolvedValue({ id: 'r1', status: 'IN_MARKETPLACE', directCompany: null } as never);
    const client = new QueryClient();
    const seen = ['request', 'r1', 'visibility'];
    const old = { requestId: 'r1', directCompanyName: 'Beta Interior', projectVisibleInMarketplace: false, companiesLeft: true, contactHolders: [] };
    client.setQueryData(seen, old);
    const lists = [['requests', 'mine'], ['requests', 'dashboard-stats']];
    for (const key of lists) client.setQueryData(key, []);
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => useSendToMarketplace('r1'), { wrapper });
    await act(async () => void (await result.current.mutateAsync()));
    expect(vi.mocked(api).mock.calls[0]).toEqual(['/requests/r1/send-to-marketplace', { method: 'POST' }]);
    expect(client.getQueryData(seen)).toEqual({ ...old, directCompanyName: null, projectVisibleInMarketplace: true });
    for (const key of [seen, ...lists]) expect(client.getQueryState(key)?.isInvalidated, key.join(' ')).toBe(true);
  });
});
