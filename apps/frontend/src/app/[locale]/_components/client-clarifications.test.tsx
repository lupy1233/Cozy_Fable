import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ro from '../../../messages/ro.json';

// e3 (etapa 9): clientul vede intrebarile in asteptare SI istoricul „Intrebare / Raspunsul tau”.

const hoisted = vi.hoisted(() => ({ data: [] as unknown[] | undefined, failed: false, error: null as unknown, readError: null as unknown, refetch: vi.fn() }));
vi.mock('@/hooks/use-claims-lifecycle', () => ({
  useClientClarifications: () => ({ data: hoisted.data, isError: !!hoisted.readError, error: hoisted.readError, refetch: hoisted.refetch }),
  useAnswerClarification: () => ({ mutate: vi.fn(), isPending: false, isError: hoisted.failed, error: hoisted.error }),
}));

import { ApiError } from '@/lib/api';
import { ClientClarifications } from './client-clarifications';

function renderList(data: unknown[]) {
  hoisted.data = data;
  return render(
    <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
      <ClientClarifications requestId="req-1" />
    </NextIntlClientProvider>,
  );
}

const pending = {
  id: 'p1',
  claimSlotId: 's1',
  questionText: 'Ce înălțime are tavanul?',
  answerText: null,
  status: 'PENDING',
  answeredAt: null,
  createdAt: '2026-11-12T08:00:00.000Z',
  companyName: 'Mobila Unicat',
};
const answered = {
  id: 'a1',
  claimSlotId: 's2',
  questionText: 'Pereții sunt drepți?',
  answerText: 'Da, sunt drepți.',
  status: 'ANSWERED',
  answeredAt: '2026-11-11T10:00:00.000Z',
  createdAt: '2026-11-10T10:00:00.000Z',
  companyName: 'B Design',
};

describe('ClientClarifications (e3)', () => {
  it('fara intrebari → nimic', () => {
    const { container } = renderList([]);
    expect(container.textContent).toBe('');
  });

  it('in asteptare + cu raspuns: formularul de raspuns si istoricul cu firma si data', () => {
    renderList([answered, pending]);
    expect(screen.getByRole('heading', { name: ro.Lifecycle.clientClarificationsTitle })).toBeTruthy();
    expect(screen.getByText('Ce înălțime are tavanul?')).toBeTruthy();
    expect(screen.getByRole('button', { name: ro.Lifecycle.sendAnswer })).toBeTruthy();
    expect(screen.getByText('Mobila Unicat a întrebat pe 12 noiembrie 2026')).toBeTruthy();

    expect(screen.getByRole('heading', { name: ro.Lifecycle.clarificationHistory.title })).toBeTruthy();
    expect(screen.getByText('B Design a întrebat pe 10 noiembrie 2026')).toBeTruthy();
    expect(screen.getByText('Pereții sunt drepți?')).toBeTruthy();
    expect(screen.getByText('Da, sunt drepți.')).toBeTruthy();
    expect(screen.getByText('Ai răspuns pe 11 noiembrie 2026')).toBeTruthy();
    // un singur formular de raspuns (doar pentru intrebarea in asteptare)
    expect(screen.getAllByRole('textbox')).toHaveLength(1);
  });

  it('doar cu raspuns: blocul nu dispare dupa raspuns, ramane istoricul', () => {
    renderList([answered]);
    expect(screen.queryByRole('heading', { name: ro.Lifecycle.clientClarificationsTitle })).toBeNull();
    expect(screen.getByRole('heading', { name: ro.Lifecycle.clarificationHistory.title })).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});

// „nimic” ar insemna ca nicio firma nu a intrebat; poate chiar o intrebare tine pe loc oferta
describe('ClientClarifications — intrebarile nu s-au putut citi', () => {
  const show = (props: Partial<Parameters<typeof ClientClarifications>[0]> = {}) =>
    render(
      <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
        <ClientClarifications requestId="req-1" {...props} />
      </NextIntlClientProvider>,
    );
  beforeEach(() => {
    hoisted.data = undefined;
    hoisted.readError = new Error('Failed to fetch');
    hoisted.refetch.mockReset();
  });
  afterEach(() => {
    hoisted.readError = null;
  });

  it.each([undefined, 'pending'] as const)('o spune si le cere din nou (only: %s)', (only) => {
    show({ only });
    expect(screen.getByRole('alert')).toHaveTextContent(ro.Lifecycle.questionsLoadError);
    fireEvent.click(screen.getByRole('button', { name: ro.Common.loadState.retry }));
    expect(hoisted.refetch).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['istoricul singur nu cere nimic', { only: 'answered' as const }],
    ['dupa livrare nu mai asteapta nimeni raspuns', { pendingFrom: null }],
    ['pagina a spus deja ca datele nu s-au incarcat', { failureShown: true }],
  ])('%s: nimic', (_why, props) => {
    expect(show(props).container.textContent).toBe('');
  });

  it('sesiunea expirata duce la conectare, nu la o eroare', () => {
    hoisted.readError = new ApiError('UNAUTHORIZED', 401, 'x');
    expect(show().container.textContent).toBe('');
  });

  it('o reimprospatare esuata lasa pe ecran intrebarile citite inainte', () => {
    hoisted.data = [pending];
    show();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('Ce înălțime are tavanul?')).toBeTruthy();
  });
});

describe('ClientClarifications — dupa ce o oferta a fost acceptata', () => {
  const show = (pendingFrom: string | null) =>
    render(
      <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
        <ClientClarifications requestId="req-1" pendingFrom={pendingFrom} />
      </NextIntlClientProvider>,
    );

  it('doar firma aleasa mai asteapta raspuns; istoricul ramane intreg', () => {
    hoisted.data = [pending, answered];
    const { unmount } = show('alta-firma');
    expect(screen.queryByText('Ce înălțime are tavanul?')).toBeNull();
    expect(screen.getByText('Pereții sunt drepți?')).toBeTruthy();
    unmount();
    show('s1');
    expect(screen.getByRole('textbox', { name: 'Ce înălțime are tavanul?' })).toBeTruthy();
  });

  it('raspunsul nu a plecat: se spune, iar textul ramane', () => {
    hoisted.data = [pending];
    hoisted.failed = true;
    show('s1');
    expect(screen.getByRole('alert').textContent).toBe(ro.Lifecycle.answerFailed);
    hoisted.failed = false;
  });

  it('firma a plecat intre timp (409): se spune asta, nu „încearcă din nou”', () => {
    Object.assign(hoisted, { data: [pending], failed: true, error: new ApiError('CLAIM_NOT_ALLOWED', 409, 'The company no longer works on this request') });
    show('s1');
    expect(screen.getByRole('alert').textContent).toBe('Firma nu mai lucrează la cererea ta, așa că întrebarea ei nu mai are nevoie de răspuns.');
    Object.assign(hoisted, { failed: false, error: null });
  });
});

describe('ClientClarifications — focusul nu ramane pe nimic', () => {
  const page = () => (
    <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
      <ClientClarifications requestId="req-1" />
    </NextIntlClientProvider>
  );
  const show = () => {
    const view = render(page());
    return () => view.rerender(page());
  };
  const answer = () => {
    const field = screen.getAllByRole('textbox')[0];
    fireEvent.change(field, { target: { value: '260 cm' } });
    const send = screen.getAllByRole('button', { name: ro.Lifecycle.sendAnswer })[0];
    send.focus();
    fireEvent.click(send);
  };
  afterEach(() => {
    hoisted.readError = null;
    hoisted.data = [];
  });

  it('„Reîncearcă”: dupa ce intrebarile s-au incarcat, pe titlul lor', () => {
    hoisted.data = undefined;
    hoisted.readError = new ApiError('INTERNAL_ERROR', 500, '');
    const again = show();
    const retry = screen.getByRole('button', { name: ro.Common.loadState.retry });
    retry.focus();
    fireEvent.click(retry);
    hoisted.readError = null;
    hoisted.data = [pending];
    again();
    expect(screen.getByRole('heading', { name: ro.Lifecycle.clientClarificationsTitle })).toHaveFocus();
  });

  it('dupa raspuns: pe intrebarile ramase, iar dupa ultima pe istoric', () => {
    const other = { ...pending, id: 'p2', claimSlotId: 's2', questionText: 'Aveți gaz?' };
    hoisted.data = [pending, other];
    const again = show();
    answer();
    // inca se trimite: nimic nu s-a schimbat pe ecran
    again();
    expect(document.body).not.toHaveFocus();
    const replied = { ...answered, id: 'p1' };
    hoisted.data = [other, replied];
    again();
    expect(screen.getByRole('heading', { name: ro.Lifecycle.clientClarificationsTitle })).toHaveFocus();
    answer();
    hoisted.data = [replied, { ...answered, id: 'p2' }];
    again();
    expect(screen.getByRole('heading', { name: ro.Lifecycle.clarificationHistory.title })).toHaveFocus();
  });

  it('un mesaj nou venit singur nu misca focusul', () => {
    hoisted.data = [];
    const again = show();
    hoisted.data = [pending];
    again();
    expect(document.body).toHaveFocus();
  });
});

describe('ClientClarifications — „Reîncearcă” care esueaza iar', () => {
  const page = () => (
    <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
      <ClientClarifications requestId="req-1" />
    </NextIntlClientProvider>
  );
  const failure = () => new ApiError('INTERNAL_ERROR', 500, '');
  beforeEach(() => {
    hoisted.data = undefined;
    hoisted.readError = null;
  });
  afterEach(() => {
    hoisted.data = [];
    hoisted.readError = null;
  });

  it('focusul se intoarce pe butonul avertizarii; cand reuseste, pe titlul intrebarilor', () => {
    hoisted.readError = failure();
    const view = render(page());
    const retry = () => screen.getByRole('button', { name: ro.Common.loadState.retry });
    const press = () => {
      retry().focus();
      fireEvent.click(retry());
      hoisted.readError = null; // se citeste din nou: avertizarea dispare
      view.rerender(page());
    };
    press();
    expect(document.body).toHaveFocus();
    hoisted.readError = failure();
    view.rerender(page());
    expect(retry()).toHaveFocus();
    press();
    hoisted.data = [pending];
    view.rerender(page());
    expect(screen.getByRole('heading', { name: ro.Lifecycle.clientClarificationsTitle })).toHaveFocus();
  });

  it('o avertizare aparuta singura nu ia focusul', () => {
    const view = render(page());
    hoisted.readError = failure();
    view.rerender(page());
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(document.body).toHaveFocus();
  });

  it('daca omul a trecut intre timp in alta parte a paginii, focusul ramane acolo', () => {
    hoisted.readError = failure();
    const both = () => (
      <>
        {page()}
        <input aria-label="altceva" />
      </>
    );
    const view = render(both());
    fireEvent.click(screen.getByRole('button', { name: ro.Common.loadState.retry }));
    screen.getByRole('textbox', { name: 'altceva' }).focus();
    hoisted.readError = null;
    hoisted.data = [pending];
    view.rerender(both());
    expect(screen.getByRole('heading', { name: ro.Lifecycle.clientClarificationsTitle })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'altceva' })).toHaveFocus();
  });
});
