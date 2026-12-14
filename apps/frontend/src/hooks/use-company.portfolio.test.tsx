import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { useDeletePortfolioItem, useSetPortfolioImage } from './use-company';

vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  api: vi.fn(),
}));
const apiMock = vi.mocked(api);

// revizia PL-3: o poza noua / un proiect sters schimba starea din Caietul de idei → se reincarca
describe('mutatiile portofoliului reincarca si Caietul de idei', () => {
  beforeEach(() => {
    apiMock.mockReset();
    apiMock.mockResolvedValue({ id: 'c1' });
  });

  function setup() {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const spy = vi.spyOn(client, 'invalidateQueries');
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const keys = () => spy.mock.calls.map((c) => JSON.stringify(c[0]?.queryKey));
    return { wrapper, keys };
  }

  it('poza noua pe proiect', async () => {
    const { wrapper, keys } = setup();
    const { result } = renderHook(() => useSetPortfolioImage(), { wrapper });
    await act(() => result.current.mutateAsync({ id: 'p1', attachmentId: 'a1' }));
    expect(keys()).toEqual(expect.arrayContaining([JSON.stringify(['company', 'inspiration-submissions']), JSON.stringify(['inspiration'])]));
  });

  it('proiect sters', async () => {
    const { wrapper, keys } = setup();
    const { result } = renderHook(() => useDeletePortfolioItem(), { wrapper });
    await act(() => result.current.mutateAsync('p1'));
    expect(keys()).toEqual(expect.arrayContaining([JSON.stringify(['company', 'inspiration-submissions']), JSON.stringify(['inspiration'])]));
  });
});
