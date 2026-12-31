import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { QuoteDto, QuoteVersionDto } from '@marketplace/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ro from '../../../messages/ro.json';
import { AcceptOfferDialog } from './accept-offer-dialog';
import { DeclineOfferDialog } from './decline-offer-dialog';
import { clearOrderArrival, orderArrival } from './order-arrival';

// Ferestrele in care clientul alege sau refuza definitiv o oferta: ce se intampla dupa e spus inainte, suma mare e cea pe
// care o plateste, iar dupa acceptare fereastra asteapta pagina comenzii.

const s = vi.hoisted(() => ({ fresh: null as unknown, accept: vi.fn(), decline: vi.fn(), declineError: null as unknown }));
vi.mock('@/hooks/use-quotes', () => ({
  useAcceptQuote: () => ({ mutate: s.accept, reset: vi.fn(), isPending: false, error: null }),
  useClientQuote: () => ({ data: s.fresh, isFetching: false, isError: false, error: null }),
  useDeclineQuote: () => ({ mutate: s.decline, reset: vi.fn(), isPending: false, error: s.declineError }),
  useRefreshQuotes: () => vi.fn(),
}));

const version = (over: Partial<QuoteVersionDto> = {}): QuoteVersionDto =>
  ({
    id: 'v1', version: 1, price: 24600, designFee: null, currency: 'RON', priceRon: 24600, priceEur: 4920, designFeeRon: null, designFeeEur: null,
    total: 24600, totalRon: 24600, totalEur: 4920, vatMode: 'VAT_EXCLUDED', vatRatePercent: 21, priceWithVat: 29766, totalWithVat: 29766,
    deliveryTerm: null, deliveryDate: null, deliveryTermValue: 6, deliveryTermUnit: 'WEEKS', warranty: null, warrantyMonths: 24,
    includesTransport: true, includesAssembly: false, designIncludes: null, validUntil: '2027-01-10T10:00:00Z', isExpired: false, ...over,
  }) as QuoteVersionDto;
const quote = (v: Partial<QuoteVersionDto> = {}): QuoteDto =>
  ({ id: 'q1', requestId: 'r1', claimSlotId: 's1', companyName: 'Firma Beta', status: 'SENT', versions: [version(v)] }) as unknown as QuoteDto;

const wrap = (ui: React.ReactNode) => (
  <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
    {ui}
  </NextIntlClientProvider>
);
function openAccept({ v, others }: { v?: Partial<QuoteVersionDto>; others?: number } = {}) {
  const q = quote(v);
  s.fresh = q;
  const onOpenChange = vi.fn();
  render(wrap(<AcceptOfferDialog quote={q} open onOpenChange={onOpenChange} others={others} />));
  return { onOpenChange, d: within(screen.getByRole('dialog', { name: 'Accepți oferta de la Firma Beta?' })) };
}

beforeEach(() => {
  vi.clearAllMocks();
  clearOrderArrival();
});

describe('AcceptOfferDialog', () => {
  it('suma mare e cea cu TVA cand firma il adauga; pretul ofertei ramane un rand, o singura data', () => {
    const { d } = openAccept();
    expect(d.getByText('Total cu TVA').parentElement!.nextElementSibling).toHaveTextContent('29.766,00 lei');
    expect(d.getAllByText(/24\.600,00 lei/)).toHaveLength(1);
    expect(d.getByText('≈ 5.953,20 EUR')).toBeInTheDocument();
  });

  it('cu TVA inclus: totalul, fara randul repetat', () => {
    const { d } = openAccept({ v: { vatMode: 'VAT_INCLUDED', totalWithVat: 24600 } });
    expect(d.getByText('Total ofertă')).toBeInTheDocument();
    expect(d.getAllByText(/24\.600,00 lei/)).toHaveLength(1);
  });

  it('ce se intampla dupa: pasul despre celelalte firme apare doar daca mai sunt', () => {
    const steps = () => screen.getAllByRole('listitem').map((li) => li.textContent);
    const { d } = openAccept({ others: 2 });
    expect(d.getByRole('heading', { name: ro.Quotes.acceptNextTitle })).toBeInTheDocument();
    expect(steps().at(-1)).toContain(ro.Quotes.acceptNext3);
  });
  it('fara alte firme: doi pasi', () => {
    openAccept({ others: 0 });
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
  });
  it('fara sa stim cate sunt: textul ramane adevarat', () => {
    openAccept();
    expect(screen.getByText(ro.Quotes.acceptNext3Maybe)).toBeInTheDocument();
    expect(screen.queryByText(ro.Quotes.acceptNext3)).toBeNull();
  });

  it('textul lung al proiectarii nu impinge butoanele: trei randuri, restul la cerere', () => {
    const { d } = openAccept({ v: { designFee: 500, designFeeRon: 500, designFeeEur: 100, designIncludes: 'Planșe pentru fiecare perete. '.repeat(30) } });
    const readAll = d.getByRole('button', { name: 'Citește tot' });
    fireEvent.click(readAll);
    expect(d.queryByRole('button', { name: 'Citește tot' })).toBeNull();
  });

  it('dupa acceptare ramane deschisa pana apare comanda, iar comanda stie ca de aici s-a venit', () => {
    vi.useFakeTimers();
    try {
      const { d, onOpenChange } = openAccept();
      fireEvent.click(d.getByRole('button', { name: 'Da, accept oferta' }));
      expect(s.accept.mock.calls[0]![0]).toEqual({ quoteId: 'q1', quoteVersionId: 'v1' });
      expect(orderArrival('r1')).toBe('Firma Beta');
      act(() => s.accept.mock.calls[0]![1].onSuccess());
      expect(d.getByRole('button', { name: ro.Quotes.acceptConfirmPending })).toBeDisabled();
      expect(d.getByRole('button', { name: 'Înapoi' })).toBeDisabled();
      expect(onOpenChange).not.toHaveBeenCalled();
      // plasa de siguranta: datele proaspete nu mai vin
      act(() => void vi.advanceTimersByTime(4_000));
      expect(onOpenChange).toHaveBeenCalledWith(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('acceptarea a esuat: pagina nu mai anunta nimic', () => {
    const { d } = openAccept();
    fireEvent.click(d.getByRole('button', { name: 'Da, accept oferta' }));
    act(() => s.accept.mock.calls[0]![1].onError());
    expect(orderArrival('r1')).toBeNull();
  });
});

describe('DeclineOfferDialog', () => {
  it('motivul si nota sunt optionale; pleaca doar dupa confirmare', () => {
    render(wrap(<DeclineOfferDialog quote={quote()} open onOpenChange={vi.fn()} />));
    const d = within(screen.getByRole('dialog'));
    expect(s.decline).not.toHaveBeenCalled();
    fireEvent.click(d.getByRole('radio', { name: ro.Quotes.declineReasons.DELIVERY_TERM }));
    fireEvent.click(d.getByRole('button', { name: ro.Quotes.decline.confirm }));
    expect(s.decline.mock.calls[0]![0]).toMatchObject({ quoteId: 'q1', reason: 'DELIVERY_TERM' });
  });

  it('refuzul n-a plecat: motivul sta langa butoane, nu la capatul textului care se deruleaza', () => {
    s.declineError = new TypeError('Failed to fetch');
    render(wrap(<DeclineOfferDialog quote={quote()} open onOpenChange={vi.fn()} />));
    const dialog = screen.getByRole('dialog');
    const why = within(dialog).getByRole('alert');
    expect(why).toHaveTextContent(ro.Quotes.apiErrors.INTERNAL_ERROR);
    const scrolls = dialog.querySelector('.overflow-y-auto');
    expect(scrolls).toContainElement(within(dialog).getByRole('textbox'));
    expect(scrolls).not.toContainElement(why);
    s.declineError = null;
  });
});
