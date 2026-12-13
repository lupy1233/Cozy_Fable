import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CompanyDto } from '@marketplace/shared';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../../../messages/en.json';
import ro from '../../../../messages/ro.json';
import { QuotingCostsSetting } from './quoting-costs-setting';

// OR-4 2b (D-OR-26): comutatorul „angajatii obisnuiti vad costurile” — il schimba doar proprietarul si managerul.

const mutate = vi.fn();
vi.mock('@/hooks/use-company', () => ({
  useUpdateQuotingSettings: () => ({ mutate, isPending: false, isSuccess: false, error: null, variables: undefined }),
}));

const company = (on: boolean) => ({ quotingManagedSeeCosts: on }) as unknown as CompanyDto;

function renderSetting(on: boolean, canManage: boolean, messages = ro, locale = 'ro') {
  return render(
    <NextIntlClientProvider locale={locale} messages={messages} timeZone="Europe/Bucharest">
      <QuotingCostsSetting company={company(on)} canManage={canManage} />
    </NextIntlClientProvider>,
  );
}

describe('QuotingCostsSetting (D-OR-26)', () => {
  beforeEach(() => mutate.mockReset());

  it('arata valoarea salvata si trimite valoarea noua la bifare', async () => {
    renderSetting(true, true);
    const box = screen.getByRole('checkbox', { name: ro.Company.quotingCostsLabel });
    expect(box).toBeChecked();
    expect(box).toHaveAccessibleDescription(ro.Company.quotingCostsHintOn);
    await userEvent.click(box);
    expect(mutate).toHaveBeenCalledWith({ managedSeeCosts: false });
  });

  it('oprita: textul spune ce vede angajatul', () => {
    renderSetting(false, true);
    expect(screen.getByRole('checkbox', { name: ro.Company.quotingCostsLabel })).not.toBeChecked();
    expect(screen.getByText(ro.Company.quotingCostsHintOff, { exact: false })).toBeInTheDocument();
  });

  it('angajatii nu o pot schimba', async () => {
    renderSetting(true, false);
    const box = screen.getByRole('checkbox', { name: ro.Company.quotingCostsLabel });
    expect(box).toBeDisabled();
    expect(screen.getByText(ro.Company.quotingCostsOnlyManagers, { exact: false })).toBeInTheDocument();
    await userEvent.click(box);
    expect(mutate).not.toHaveBeenCalled();
  });

  it('are text in engleza', () => {
    renderSetting(true, true, en, 'en');
    expect(screen.getByRole('checkbox', { name: en.Company.quotingCostsLabel })).toBeInTheDocument();
  });
});
