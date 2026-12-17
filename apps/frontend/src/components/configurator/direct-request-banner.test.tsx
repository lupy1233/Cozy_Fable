import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ro from '../../messages/ro.json';
import { DirectRequestBanner } from './direct-request-banner';

// PL-3: banda din formular — cererea merge doar la firma; pe ciorna se poate trimite la toate firmele, la editare nu
const mutate = vi.fn();
const state: { isError: boolean } = { isError: false };
vi.mock('@/hooks/use-branded-form', () => ({
  useDetachBrandedForm: (token: string) => ({ mutate: () => mutate(token), isPending: false, isError: state.isError }),
}));

const d = ro.Configurator.direct;
const target = { companyId: 'c1', companyName: 'Firma de probă', slug: 'mobila-proba' };
const renderBanner = (token: string | null) =>
  render(
    <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
      <DirectRequestBanner target={target} token={token} />
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  mutate.mockReset();
  state.isError = false;
});

describe('DirectRequestBanner', () => {
  it('ciorna: numele firmei si „trimite la toate firmele” pe tokenul ciornei', () => {
    renderBanner('tok');
    expect(screen.getByText('Firma de probă').tagName).toBe('STRONG');
    fireEvent.click(screen.getByRole('button', { name: d.toMarketplace }));
    expect(mutate).toHaveBeenCalledWith('tok');
  });

  it('editarea unei cereri publicate: fara buton, cu trimiterea la pagina cererii', () => {
    renderBanner(null);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText(d.releaseFromRequest)).toBeTruthy();
  });

  it('eroare la schimbare: mesajul', () => {
    state.isError = true;
    renderBanner('tok');
    expect(screen.getByRole('alert').textContent).toBe(d.toMarketplaceFailed);
  });
});
