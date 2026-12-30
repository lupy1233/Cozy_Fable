import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CompanyDto } from '@marketplace/shared';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, expect, it, vi } from 'vitest';
import ro from '../../../../messages/ro.json';
import { QuotingCostsSetting } from './quoting-costs-setting';

// Comutatorul se salveaza la bifare. Fara semnal, cererea trebuie sa pice pe loc: altfel ar astepta reteaua, oprit si fara nicio vorba.
afterEach(() => { onlineManager.setOnline(true); vi.unstubAllGlobals(); });

it('fara semnal spune ca nu s-a salvat, isi pastreaza valoarea si se poate apasa din nou', async () => {
  const fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
  vi.stubGlobal('fetch', fetch);
  onlineManager.setOnline(false);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}>
      <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
        <QuotingCostsSetting company={{ quotingManagedSeeCosts: true } as unknown as CompanyDto} canManage />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  const box = screen.getByRole('checkbox', { name: ro.Company.quotingCostsLabel });
  await userEvent.click(box);
  expect(await screen.findByRole('alert')).toHaveTextContent(ro.Quoting.errors.network);
  expect(fetch).toHaveBeenCalled();
  await waitFor(() => expect(box).toBeEnabled());
  expect(box).toBeChecked();
});
