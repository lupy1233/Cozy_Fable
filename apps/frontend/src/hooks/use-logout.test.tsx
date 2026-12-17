import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ro from '../messages/ro.json';

// OR-4 c1 runda 2 (R2): deconectarea cu editari de ofertare nesalvate — intai salvarea (cel mult ~2 s), apoi confirmarea
// cu ce s-ar pierde; „Anulează” pastreaza sesiunea; dublu clic = o singura deconectare.
const state = vi.hoisted(() => ({
  summary: { projects: 0, cabinets: 0 },
  left: { projects: 0, cabinets: 0 },
  flushes: 0,
  logouts: 0,
}));
vi.mock('@/lib/quoting/saver-registry', () => ({
  unsavedSummary: () => state.summary,
  flushAllSaves: async () => {
    state.flushes += 1;
    return state.left;
  },
  clearQuotingMemory: () => undefined,
}));
vi.mock('@/lib/api', async (orig) => {
  const actual = await orig<typeof import('@/lib/api')>();
  return {
    ...actual,
    api: vi.fn(async (path: string) => {
      if (path === '/auth/logout') state.logouts += 1;
      return { loggedOut: true };
    }),
  };
});
vi.mock('@/lib/session-hint-context', () => ({ useSetSessionHint: () => () => undefined, useSessionHint: () => null }));
vi.mock('@/lib/session-cleanup', () => ({ clearUserLocalData: async () => undefined, forgetLocalOwner: () => undefined, adoptLocalOwner: async () => undefined }));

import { useLogout } from './use-auth';

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>
    <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
      {children}
    </NextIntlClientProvider>
  </QueryClientProvider>
);

let confirmSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  Object.assign(state, { summary: { projects: 0, cabinets: 0 }, left: { projects: 0, cabinets: 0 }, flushes: 0, logouts: 0 });
  confirmSpy = vi.spyOn(window, 'confirm');
});
afterEach(() => confirmSpy.mockRestore());

describe('deconectarea cu editari de ofertare nesalvate (R2)', () => {
  it('nimic nesalvat: deconectare imediata, fara salvare si fara intrebare', async () => {
    const h = renderHook(() => useLogout(), { wrapper });
    act(() => h.result.current.mutate());
    await waitFor(() => expect(state.logouts).toBe(1));
    expect(state.flushes).toBe(0);
    expect(confirmSpy).not.toHaveBeenCalled();
  });

  it('salvarea reuseste in timp: deconectare fara intrebare', async () => {
    state.summary = { projects: 1, cabinets: 2 };
    const h = renderHook(() => useLogout(), { wrapper });
    act(() => h.result.current.mutate());
    await waitFor(() => expect(state.logouts).toBe(1));
    expect(state.flushes).toBe(1);
    expect(confirmSpy).not.toHaveBeenCalled();
  });

  it('ramane nesalvat: intrebarea spune cate proiecte si corpuri; „Anulează” pastreaza sesiunea', async () => {
    state.summary = state.left = { projects: 2, cabinets: 3 };
    confirmSpy.mockReturnValue(false);
    const h = renderHook(() => useLogout(), { wrapper });
    act(() => h.result.current.mutate());
    await waitFor(() => expect(confirmSpy).toHaveBeenCalledTimes(1));
    const text = String(confirmSpy.mock.calls[0][0]);
    expect(text).toMatch(/2 proiecte/);
    expect(text).toMatch(/3 corpuri/);
    await new Promise((r) => setTimeout(r, 20));
    expect(state.logouts).toBe(0);
    // „OK”: deconectare
    confirmSpy.mockReturnValue(true);
    act(() => h.result.current.mutate());
    await waitFor(() => expect(state.logouts).toBe(1));
  });

  it('dublu clic in timpul salvarii: o singura salvare si o singura deconectare', async () => {
    state.summary = { projects: 1, cabinets: 1 };
    const h = renderHook(() => useLogout(), { wrapper });
    act(() => {
      h.result.current.mutate();
      h.result.current.mutate();
    });
    await waitFor(() => expect(state.logouts).toBe(1));
    expect(state.flushes).toBe(1);
  });
});
