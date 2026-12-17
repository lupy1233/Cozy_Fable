import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ro from '../../../../../messages/ro.json';

// PL-2 (D-OR-34): "Vezi datele acum" — doar prin dialog cu bifa obligatorie.

const hoisted = vi.hoisted(() => ({ mutate: vi.fn(), reset: vi.fn() }));
vi.mock('@/hooks/use-claims-lifecycle', () => ({
  useRevealClientData: () => ({ mutate: hoisted.mutate, reset: hoisted.reset, isPending: false, error: null }),
}));

import { ClientDataRevealButton } from './client-data-reveal-button';

function renderButton(canRevealNow: boolean, visibleFrom: string | null = null, qc = new QueryClient()) {
  return render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
        <ClientDataRevealButton claimSlotId="s1" visibleFrom={visibleFrom} canRevealNow={canRevealNow} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

const t = ro.Quotes.workspace.revealNow;

describe('ClientDataRevealButton (PL-2)', () => {
  beforeEach(() => {
    hoisted.mutate.mockReset();
  });

  it('fara drept de alegere: doar explicatia, fara buton', () => {
    renderButton(false);
    expect(screen.getByText(t.managedOnly)).toBeTruthy();
    expect(screen.queryByRole('button', { name: t.cta })).toBeNull();
  });

  it('confirmarea cere bifa; abia dupa bifa se trimite cererea', () => {
    renderButton(true);
    fireEvent.click(screen.getByRole('button', { name: t.cta }));
    expect(screen.getByText(t.loss)).toBeTruthy();
    const confirm = screen.getByRole('button', { name: t.confirm }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.click(confirm);
    expect(hoisted.mutate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText(t.ack));
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);
    expect(hoisted.mutate).toHaveBeenCalledTimes(1);
  });

  // revizia PL-2: la finalul gratiei se reincarca si chatul; momentul deja trecut → reverificare scurta
  it('gratia terminata dupa ceasul browserului: reincarca fisa si chatul dupa 2 s', () => {
    vi.useFakeTimers();
    try {
      const qc = new QueryClient();
      const spy = vi.spyOn(qc, 'invalidateQueries');
      renderButton(true, new Date(Date.now() - 1_000).toISOString(), qc);
      expect(spy).not.toHaveBeenCalled();
      vi.advanceTimersByTime(2_100);
      const keys = spy.mock.calls.map((c) => JSON.stringify(c[0]?.queryKey));
      expect(keys).toEqual(expect.arrayContaining(['["quotes"]', '["lifecycle"]', '["chat"]']));
    } finally {
      vi.useRealTimers();
    }
  });
});
