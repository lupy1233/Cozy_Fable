import { act, fireEvent, render, screen } from '@testing-library/react';
import type { RequestStatus } from '@marketplace/shared';
import { NextIntlClientProvider } from 'next-intl';
import { useState } from 'react';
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

const onSent = vi.fn();
// fereastra e a paginii: o deschide si butonul de sus
function Page({ status, actionAbove }: { status: RequestStatus; actionAbove: boolean }) {
  const [confirm, setConfirm] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setConfirm(true)}>de sus</button>
      <DirectRequestCard id="r1" status={status} target={target} confirm={confirm} onConfirm={setConfirm} actionAbove={actionAbove} onSent={onSent} />
    </>
  );
}
function renderCard(status: RequestStatus, actionAbove = false) {
  return render(
    <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
      <Page status={status} actionAbove={actionAbove} />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  mutate.mockReset();
  onSent.mockReset();
});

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

  // cererea expirata nu mai e vazuta de nimeni: „o vede” ar fi fals
  it('expirata: la trecut, cu butonul', () => {
    renderCard('EXPIRED');
    expect(screen.getByText(d.bodyExpired.replace('{company}', 'Firma de probă'))).toBeTruthy();
    expect(screen.queryByText(d.body.replace('{company}', 'Firma de probă'))).toBeNull();
    expect(screen.getByRole('button', { name: d.release })).toBeTruthy();
  });

  it('butonul e sus, sub propozitia despre cerere: cardul nu il repeta, dar fereastra lui se deschide de acolo', () => {
    renderCard('EXPIRED', true);
    expect(screen.queryByRole('button', { name: d.release })).toBeNull();
    expect(screen.queryByText(d.releaseHint)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'de sus' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click([...dialog.querySelectorAll('button')].find((el) => el.textContent === d.release)!);
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(onSent).not.toHaveBeenCalled();
    act(() => mutate.mock.calls[0][1].onSuccess());
    expect(onSent).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it.each(['CLAIMED_PARTIAL', 'CLAIMED_FULL', 'OFFERS_RECEIVED', 'ACCEPTED'] as RequestStatus[])('%s: fara buton', (status) => {
    renderCard(status);
    expect(screen.queryByRole('button', { name: d.release })).toBeNull();
  });
});
