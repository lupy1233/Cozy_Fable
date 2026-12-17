import { fireEvent, render, screen } from '@testing-library/react';
import type { RequestStatus } from '@marketplace/shared';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ro from '../../../../messages/ro.json';
import { DirectRequestCard } from './direct-request-card';

// PL-3: cererea trimisa doar unei firme — „Trimite in marketplace” doar cand firma nu lucreaza la ea, cu confirmare
const mutate = vi.fn();
vi.mock('@/hooks/use-branded-form', () => ({
  useSendToMarketplace: () => ({ mutate, reset: vi.fn(), isPending: false, error: null }),
}));

const d = ro.Requests.direct;
const target = { companyId: 'c1', companyName: 'Firma de probă', slug: 'mobila-proba' };

function renderCard(status: RequestStatus) {
  return render(
    <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
      <DirectRequestCard id="r1" status={status} target={target} />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => mutate.mockReset());

describe('DirectRequestCard', () => {
  it('nepreluata: butonul cere confirmare, apoi trimite', () => {
    renderCard('IN_MARKETPLACE');
    expect(screen.getByRole('heading', { name: d.title.replace('{company}', 'Firma de probă') })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: d.release }));
    expect(mutate).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog');
    fireEvent.click([...dialog.querySelectorAll('button')].find((el) => el.textContent === d.release)!);
    expect(mutate).toHaveBeenCalledTimes(1);
  });

  it.each(['CLAIMED_PARTIAL', 'CLAIMED_FULL', 'OFFERS_RECEIVED', 'ACCEPTED'] as RequestStatus[])('%s: fara buton', (status) => {
    renderCard(status);
    expect(screen.queryByRole('button', { name: d.release })).toBeNull();
  });
});
