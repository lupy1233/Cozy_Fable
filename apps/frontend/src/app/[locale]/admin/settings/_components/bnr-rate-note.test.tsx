import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ro from '../../../../../messages/ro.json';
import { BnrRateNote } from './bnr-rate-note';

// 2026-12-10 (docs/07 D-E15-1): sub randul cursului — de unde vine (BNR + data, sau scris de mana)
// si butonul care il aduce acum de la BNR.

const mutate = vi.fn();
const toastSuccess = vi.fn();
const toastInfo = vi.fn();
const toastError = vi.fn();

vi.mock('@/hooks/use-admin', () => ({
  useRefreshBnrRate: () => ({ mutate, isPending: false }),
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
      <BnrRateNote rateDate={rateDate} />
    </NextIntlClientProvider>,
  );
}

type Handlers = { onSuccess: (res: unknown) => void; onError: (err: unknown) => void };
const handlers = () => mutate.mock.calls[0][1] as Handlers;

describe('BnrRateNote', () => {
  beforeEach(() => {
    mutate.mockReset();
    toastSuccess.mockReset();
    toastInfo.mockReset();
    toastError.mockReset();
  });

  it('cu data: spune ca e cursul BNR si din ce zi', () => {
    renderNote('2026-12-09');
    expect(screen.getByText('Curs BNR din 9 decembrie 2026.')).toBeTruthy();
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
});
