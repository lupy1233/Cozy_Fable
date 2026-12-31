import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { useRepostWithChangesById } from './use-repost-with-changes';

vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  api: vi.fn(),
}));

describe('useRepostWithChangesById', () => {
  it('intervalul de pret al camerelor vechi nu ramane langa cele noi', async () => {
    vi.mocked(api).mockResolvedValue({ id: 'r1', status: 'IN_MARKETPLACE', attachments: [] } as never);
    const client = new QueryClient();
    const keys = [['request', 'r1', 'price-range'], ['request', 'r1', 'visibility'], ['requests', 'mine'], ['requests', 'dashboard-stats']];
    for (const key of keys) client.setQueryData(key, {});
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const repost = renderHook(() => useRepostWithChangesById('r1'), { wrapper });
    await act(async () => void (await repost.result.current.mutateAsync({} as never)));
    expect(vi.mocked(api).mock.calls[0][0]).toBe('/requests/r1/repost-with-changes');
    for (const key of keys) expect(client.getQueryState(key)?.isInvalidated, key.join(' ')).toBe(true);
    expect(client.getQueryData(['request', 'r1'])).toMatchObject({ status: 'IN_MARKETPLACE' });
  });
});
