import { fireEvent, render, screen, within } from '@testing-library/react';
import type { CompanySitePhotosDto } from '@marketplace/shared';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ro from '../../../../messages/ro.json';
import { SitePhotos } from './site-photos';

// D-E15-3: cardul „Poze de pe site-ul firmei” din profilul firmei.
const empty: CompanySitePhotosDto = {
  available: true, websiteUrl: null, consentAt: null, status: null, failure: null, lastRunAt: null, lastAdded: 0, nextSearchAt: null, photos: [],
};
let data: CompanySitePhotosDto | undefined;
const calls = { save: vi.fn(), withdraw: vi.fn(), search: vi.fn(), add: vi.fn(), dismiss: vi.fn() };
const action = (mutate: ReturnType<typeof vi.fn>) => ({ mutate, reset: vi.fn(), isPending: false, error: null });
vi.mock('@/hooks/use-company-site-photos', () => ({
  useCompanySitePhotos: () => ({ data }),
  useSaveCompanySite: () => action(calls.save),
  useWithdrawCompanySiteConsent: () => action(calls.withdraw),
  useSearchCompanySite: () => action(calls.search),
  useAddSitePhotoToPortfolio: () => action(calls.add),
  useDismissSitePhoto: () => action(calls.dismiss),
}));

const c = ro.Company.sitePhotos;
const show = (canManage = true) =>
  render(
    <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
      <SitePhotos canManage={canManage} />
    </NextIntlClientProvider>,
  );

describe('SitePhotos (D-E15-3)', () => {
  beforeEach(() => {
    data = { ...empty };
    Object.values(calls).forEach((m) => m.mockReset());
  });

  it('oprita din Admin sau fara plan: nu se vede nimic; nici pentru un angajat fara drept', () => {
    data = { ...empty, available: false };
    expect(show().container).toBeEmptyDOMElement();
    data = { ...empty };
    expect(show(false).container).toBeEmptyDOMElement();
  });

  it('fara bifa sau cu o adresa gresita nu se trimite nimic', () => {
    show();
    const checkbox = screen.getByRole('checkbox', { name: c.consent });
    expect(checkbox).not.toBeChecked();
    fireEvent.change(screen.getByLabelText(c.website), { target: { value: 'http://localhost:3001' } });
    fireEvent.click(screen.getByRole('button', { name: c.save }));
    expect(screen.getByText(c.websiteError)).toBeInTheDocument();
    expect(screen.getByText(c.consentError)).toBeInTheDocument();
    expect(calls.save).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(c.website), { target: { value: ' www.firma.ro ' } });
    fireEvent.click(checkbox);
    fireEvent.click(screen.getByRole('button', { name: c.save }));
    expect(calls.save.mock.calls[0][0]).toEqual({ websiteUrl: 'www.firma.ro', consent: true });
  });

  it('un acord dat se poate retrage si cu functia oprita, cu confirmare', () => {
    data = { ...empty, available: false, websiteUrl: 'https://firma.ro/', consentAt: '2026-12-18T10:00:00Z' };
    show();
    expect(screen.getByText(c.unavailable)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: c.searchAgain })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: c.withdraw }));
    expect(calls.withdraw).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: c.withdraw }));
    expect(calls.withdraw).toHaveBeenCalledTimes(1);
  });

  it('adresa schimbata cere din nou bifa', () => {
    data = { ...empty, websiteUrl: 'https://firma.ro/', consentAt: '2026-12-18T10:00:00Z', status: 'DONE', lastRunAt: '2026-12-18T10:05:00Z' };
    show();
    fireEvent.click(screen.getByRole('button', { name: c.changeSite }));
    expect(screen.getByRole('checkbox', { name: c.consent })).not.toBeChecked();
  });

  it('starile cautarii: in lucru, esuata, prea devreme', () => {
    const active = { ...empty, websiteUrl: 'https://firma.ro/', consentAt: '2026-12-18T10:00:00Z' };
    data = { ...active, status: 'QUEUED' };
    const { unmount } = show();
    expect(screen.getByRole('status')).toHaveTextContent(c.searching);
    expect(screen.getByRole('button', { name: c.searchAgain })).toBeDisabled();
    unmount();
    data = { ...active, status: 'FAILED', failure: 'OTHER_SITE', nextSearchAt: '2026-12-18T11:00:00Z' };
    show();
    expect(screen.getByText(c.failure.OTHER_SITE)).toBeInTheDocument();
    expect(screen.getByText(/13:00/)).toBeInTheDocument();
  });

  it('poza aleasa cere un titlu; cea nepotrivita se da la o parte', () => {
    data = { ...empty, websiteUrl: 'https://firma.ro/', consentAt: '2026-12-18T10:00:00Z', status: 'DONE', photos: [{ id: 'p1', imageUrl: 'https://s/1' }, { id: 'p2', imageUrl: 'https://s/2' }] };
    show();
    const cards = screen.getAllByRole('listitem');
    fireEvent.click(within(cards[1]).getByRole('button', { name: new RegExp(c.dismiss) }));
    expect(calls.dismiss).toHaveBeenCalledWith('p2');
    fireEvent.click(within(cards[0]).getByRole('button', { name: new RegExp(c.add) }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: c.add }));
    expect(calls.add).not.toHaveBeenCalled();
    fireEvent.change(within(dialog).getByLabelText(ro.Company.portfolioTitle), { target: { value: 'Bucătărie' } });
    fireEvent.click(within(dialog).getByRole('button', { name: c.add }));
    expect(calls.add.mock.calls[0][0]).toEqual({ id: 'p1', title: 'Bucătărie' });
  });
});
