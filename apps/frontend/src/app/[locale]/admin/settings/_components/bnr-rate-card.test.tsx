import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ro from '../../../../../messages/ro.json';
import { BnrRateCard } from './bnr-rate-card';
import { FIELD, SettingsDraftProvider } from './settings-drafts';

// 2026-12-10 (docs/07 D-E15-1): cardul cursului — valoarea, de unde vine (BNR + data, sau scris de mana),
// butonul care il aduce acum de la BNR si introducerea manuala.

vi.mock('@/i18n/routing', () => ({ Link: () => null }));

const mutate = vi.fn();
const setField = vi.fn();
const toastSuccess = vi.fn();
const toastInfo = vi.fn();
const toastError = vi.fn();

vi.mock('@/hooks/use-admin', () => ({
  useRefreshBnrRate: () => ({ mutate, isPending: false }),
  useAdminPlans: () => ({ data: undefined }),
  useUpdateSetting: () => ({ mutateAsync: vi.fn() }),
  useUpdatePenaltyRule: () => ({ mutateAsync: vi.fn() }),
  useUpdatePlan: () => ({ mutateAsync: vi.fn() }),
  useUpdatePackage: () => ({ mutateAsync: vi.fn() }),
  useUpdateAiPackage: () => ({ mutateAsync: vi.fn() }),
  useUpdateThreshold: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock('@/components/ui/toaster', () => ({
  toast: {
    success: (m: string) => toastSuccess(m),
    info: (m: string) => toastInfo(m),
    error: (m: string) => toastError(m),
  },
}));

const t = ro.Admin.settings.bnr;

function renderNote(rateDate: string | null) {
  return render(
    <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
      <SettingsDraftProvider value={{ drafts: {}, setField, problems: {}, failures: {}, busy: false }}>
        <BnrRateCard
          server="5.3494"
          rateDate={rateDate}
          data={{ settings: [{ key: 'eur_ron_rate', value: '5.3494' }], rules: [], plans: [], packages: [], aiPackages: [], thresholds: [] }}
        />
      </SettingsDraftProvider>
    </NextIntlClientProvider>,
  );
}

type Handlers = { onSuccess: (res: unknown) => void; onError: (err: unknown) => void };
const handlers = () => mutate.mock.calls[0][1] as Handlers;

describe('BnrRateCard', () => {
  beforeEach(() => {
    mutate.mockReset();
    setField.mockReset();
    toastSuccess.mockReset();
    toastInfo.mockReset();
    toastError.mockReset();
  });

  it('cu data: spune ca e cursul BNR si din ce zi', () => {
    renderNote('2026-12-09');
    expect(screen.getByText(/^BNR · 9 decembrie 2026 · /)).toBeTruthy();
    expect(screen.queryByText(t.manual)).toBeNull();
  });

  it('fara data: spune ca valoarea e scrisa de mana', () => {
    renderNote(null);
    expect(screen.getByText(t.manual)).toBeTruthy();
  });

  it('butonul cere cursul si anunta rezultatul', () => {
    renderNote(null);
    fireEvent.click(screen.getByRole('button', { name: t.refresh }));
    expect(mutate).toHaveBeenCalledTimes(1);

    handlers().onSuccess({ status: 'UPDATED', rate: 5.3494, date: '2026-12-09' });
    expect(toastSuccess).toHaveBeenCalledWith('Curs actualizat: 1 EUR = 5,3494 lei (BNR, 9 decembrie 2026).');

    handlers().onSuccess({ status: 'UNCHANGED', rate: 5.3494, date: '2026-12-09' });
    expect(toastInfo).toHaveBeenCalledWith('Cursul e deja cel mai nou publicat de BNR (9 decembrie 2026).');

    handlers().onError(new Error('retea'));
    expect(toastError).toHaveBeenCalledWith(t.failed);
  });

  it('introducerea manuala: accepta virgula, refuza textul si ajunge in modificarile nesalvate', () => {
    renderNote('2026-12-09');
    expect(screen.getByText('5,3494')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: t.enter }));
    const input = screen.getByRole('textbox', { name: ro.Admin.settings.items.eur_ron_rate.label }) as HTMLInputElement;
    expect(input.value).toBe('5,3494');

    fireEvent.change(input, { target: { value: 'abc' } });
    expect(screen.getByText(ro.Admin.settings.problems.decimal)).toBeTruthy();
    expect((screen.getByRole('button', { name: ro.Admin.settings.apply }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(input, { target: { value: '5,41' } });
    fireEvent.click(screen.getByRole('button', { name: ro.Admin.settings.apply }));
    expect(setField).toHaveBeenCalledWith(FIELD.setting('eur_ron_rate'), '5,41', '5.3494');
  });
});
