import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { QuoteDto, QuoteVersionDto } from '@marketplace/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useRequestQuotes } from '@/hooks/use-quotes';
import { useRequest } from '@/hooks/use-requests';
import { api, ApiError } from '@/lib/api';
import ro from '../../../messages/ro.json';
import { ClientOffer } from './client-offer';
import { clearOrderArrival, orderArrival } from './order-arrival';

// „Da, accept oferta” cu hook-urile adevarate: numai serverul e jucat aici. Ce vede clientul cand ceva se schimba sau nu merge
// chiar atunci: versiune noua, eroare, fara retea, oferta expirata, acceptata dar cu recitirile intarziate sau picate.
vi.mock('@/lib/api', async (load) => ({ ...(await load<typeof import('@/lib/api')>()), api: vi.fn() }));

const Q = ro.Quotes;
const version = (over: Partial<QuoteVersionDto> = {}): QuoteVersionDto =>
  ({
    id: 'v1', version: 1, isExtra: false, price: 24600, designFee: null, currency: 'RON', priceRon: 24600, priceEur: 4920, designFeeRon: null, designFeeEur: null,
    total: 24600, totalRon: 24600, totalEur: 4920, deliveryTerm: null, deliveryDate: null, warranty: null, description: '', validUntil: '2027-01-10T10:00:00Z', isExpired: false,
    sentAt: '2026-12-20T10:00:00Z', changeRequest: null, attachments: [], roomPrices: [], vatMode: 'VAT_EXCLUDED', vatRatePercent: 21, priceWithVat: 29766, totalWithVat: 29766,
    deliveryTermValue: 6, deliveryTermUnit: 'WEEKS', deliveryWorkingDays: 30, warrantyMonths: 24, includesTransport: true, includesAssembly: true, designIncludes: null, ...over,
  }) as unknown as QuoteVersionDto;
const quote = (over: Partial<QuoteDto> = {}): QuoteDto =>
  ({
    id: 'q1', claimSlotId: 's1', requestId: 'r1', companyId: 'c1', companyName: 'Firma Beta', currency: 'RON', status: 'SENT', versionsUsed: 1, versionLimitReached: false,
    eurRonRate: 5, eurRonRateDate: null, versions: [version()], consultationInvites: [], changeRequests: [], acceptedAt: null, acceptedVersionId: null, declinedAt: null, declineReason: null, declineNote: null, ...over,
  }) as unknown as QuoteDto;
const withV2 = () => quote({ versions: [version(), version({ id: 'v2', version: 2, price: 31900, total: 31900, totalWithVat: 38599 })] });
const expired = () => quote({ status: 'EXPIRED', versions: [version({ isExpired: true })] });

/** serverul: oferta de acum, raspunsul la ce trimite clientul (acceptarea, o cerere) si, cand e pus, ce patesc citirile */
const server = { quote: quote(), hasRequest: true, accept: (): unknown => undefined, read: null as null | (() => Promise<never>) };
const sent: string[] = [];
const moved: { text: string; to: unknown }[] = [];
let client: QueryClient;

function Page() {
  const quotes = useRequestQuotes('r1');
  const request = useRequest('r1');
  // ca pe pagina ofertelor: cererea devenita comanda ia locul lor
  if (request.data?.status === 'ACCEPTED') return <p>Comanda la {quotes.data?.find((q) => q.status === 'ACCEPTED')?.companyName}</p>;
  return quotes.data?.map((q) => <ClientOffer key={q.id} quote={q} includesPaidDesign={false} headingLevel="h2" pendingChange={null} onDecline={() => {}} />);
}

const pass = (ms = 50) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
/** evenimentul live: use-socket.ts invalideaza ofertele */
const live = async () => { void client.invalidateQueries({ queryKey: ['quotes'] }); await pass(); };
const card = () => screen.queryByRole('button', { name: Q.accept });
const win = () => within(screen.getByRole('dialog', { name: 'Accepți oferta de la Firma Beta?' }));
const yes = () => win().getByRole('button', { name: Q.acceptConfirmCta });
const say = async () => { fireEvent.click(yes()); await pass(); };
const back = async () => { fireEvent.click(win().getByRole('button', { name: Q.acceptConfirmCancel })); await pass(); };
/** motivul sta langa butoane, nu in partea care se deruleaza */
const reason = () => {
  const alert = win().getByRole('alert');
  const scrolls = screen.getByRole('dialog').querySelector('.overflow-y-auto');
  expect(scrolls).not.toBeNull();
  expect(scrolls).not.toContainElement(alert);
  return alert;
};

async function showPage() {
  render(
    <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
      <QueryClientProvider client={client}><Page /></QueryClientProvider>
    </NextIntlClientProvider>,
  );
  await pass();
}
async function openWindow() {
  await showPage();
  fireEvent.click(card()!);
  await pass();
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-28T12:00:00Z') });
  Object.assign(server, { quote: quote(), hasRequest: true, read: null, accept: () => { throw new Error('neasteptat'); } });
  sent.length = 0;
  moved.length = 0;
  clearOrderArrival();
  Element.prototype.scrollIntoView = function (this: Element, to: unknown) { moved.push({ text: this.textContent ?? '', to }); } as never;
  client = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false } } });
  client.setQueryData(['auth', 'me'], { id: 'u1' });
  vi.mocked(api).mockImplementation(async (path, init) => {
    if (init?.method === 'POST') { if (init.body) sent.push(JSON.parse(String(init.body)).quoteVersionId); return server.accept() as never; }
    if (server.read) return server.read();
    if (path === '/requests/r1') { if (!server.hasRequest) throw new ApiError('INTERNAL_ERROR', 500, ''); return { id: 'r1', status: 'NEGOTIATION', attachments: [] } as never; }
    // ca serverul: din lista clientului lipsesc ofertele retrase, citita singura oferta vine in orice stare
    return (path === '/client/quotes/q1' ? server.quote : [server.quote].filter((q) => q.status !== 'WITHDRAWN')) as never;
  });
});
afterEach(() => {
  onlineManager.setOnline(true);
  vi.useRealTimers();
  delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
});

describe('fereastra de acceptare: versiune noua in timp ce clientul citeste', () => {
  it('anuntul vine in ecran, iar „da” asteapta: o atingere pornita spre suma veche nu o accepta pe cea noua', async () => {
    await openWindow();
    expect(yes()).toBeEnabled(); // prima citire nu tine butonul
    expect(moved).toHaveLength(0);
    server.quote = withV2();
    await live();
    expect(screen.getByRole('dialog')).toHaveTextContent('38.599,00 lei');
    expect(moved).toEqual([{ text: Q.acceptVersionChanged, to: { block: 'start' } }]);
    await say();
    expect(sent).toEqual([]);
    await pass(1_300);
    expect(yes()).toBeDisabled();
    await pass(200);
    expect(yes()).toBeEnabled();
    await say();
    expect(sent).toEqual(['v2']);
    expect(moved).toHaveLength(1);
  });

  it('serverul a raspuns 409: la fel, si abia al doilea „da” trimite versiunea noua', async () => {
    server.accept = () => { server.quote = withV2(); throw new ApiError('QUOTE_VERSION_CHANGED', 409, ''); };
    await openWindow();
    await say();
    expect(sent).toEqual(['v1']);
    expect(win().getAllByText(Q.acceptVersionChanged)).toHaveLength(1);
    expect(win().queryByRole('alert')).toBeNull();
    expect(moved.at(-1)).toEqual({ text: Q.acceptVersionChanged, to: { block: 'start' } });
    await say();
    expect(sent).toEqual(['v1']);
    await pass(1_600);
    await say();
    expect(sent).toEqual(['v1', 'v2']);
  });

  it.each([
    ['409', () => { throw new ApiError('QUOTE_VERSION_CHANGED', 409, ''); }],
    ['500', () => { throw new ApiError('INTERNAL_ERROR', 500, ''); }],
  ])('versiunea noua a sosit cat raspunsul (%s) era pe drum: asteptarea incepe dupa el', async (_code, answer) => {
    let done!: () => void;
    server.accept = async () => { await new Promise<void>((r) => { done = r; }); return answer(); };
    await openWindow();
    await say();
    server.quote = withV2();
    await live();
    await pass(5_000);
    await act(async () => { done(); });
    await pass();
    expect(yes()).toBeDisabled();
    expect(moved.at(-1)?.text).toBe(Q.acceptVersionChanged);
    await pass(1_600);
    expect(yes()).toBeEnabled();
  });

  it('inchisa in timpul asteptarii si deschisa din nou: cardul arata deja versiunea noua, deci butonul nu mai asteapta', async () => {
    await openWindow();
    server.quote = withV2();
    await live();
    await back();
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(card()!);
    await pass();
    expect(yes()).toBeEnabled();
    expect(win().queryByText(Q.acceptVersionChanged)).toBeNull();
  });
});

describe('fereastra de acceptare: nu s-a putut', () => {
  it.each([
    ['raspuns 500', () => new ApiError('INTERNAL_ERROR', 500, '')],
    ['fara retea', () => new TypeError('Failed to fetch')],
  ])('%s: motivul langa butoane, oriunde a ajuns cu cititul; poate incerca din nou', async (_name, error) => {
    server.accept = () => { throw error(); };
    await openWindow();
    await say();
    expect(reason()).toHaveTextContent(Q.apiErrors.INTERNAL_ERROR);
    expect(orderArrival('r1')).toBeNull();
    expect(yes()).toBeEnabled();
    await say();
    expect(sent).toEqual(['v1', 'v1']);
  });

  it('oferta a expirat cu fereastra deschisa: fereastra ramane si spune de ce', async () => {
    await openWindow();
    server.quote = expired();
    await live();
    expect(reason()).toHaveTextContent(Q.apiErrors.QUOTE_EXPIRED);
    expect(yes()).toBeDisabled();
    await back();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(card()).toBeNull();
  });

  it('cardul nu stia ca oferta a expirat: dupa inchidere nu mai ofera acceptarea', async () => {
    await openWindow();
    await back();
    expect(card()).toBeInTheDocument();
    server.quote = expired();
    fireEvent.click(card()!);
    await pass();
    expect(reason()).toHaveTextContent(Q.apiErrors.QUOTE_EXPIRED);
    await back();
    expect(card()).toBeNull();
    expect(screen.getByRole('button', { name: Q.requestExtension })).toBeInTheDocument();
  });

  it('cardul nu stia ca oferta a fost retrasa: fereastra spune ca nu se mai poate, iar dupa inchidere oferta nu mai e', async () => {
    await openWindow();
    await back();
    server.quote = quote({ status: 'WITHDRAWN' });
    fireEvent.click(card()!);
    await pass();
    expect(reason()).toHaveTextContent(Q.apiErrors.QUOTE_ACCEPT_NOT_ALLOWED);
    expect(yes()).toBeDisabled();
    await back();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(card()).toBeNull();
  });

  it('versiunea noua aflata abia in fereastra: dupa inchidere si cardul arata suma ei', async () => {
    await openWindow();
    await back();
    server.quote = withV2();
    fireEvent.click(card()!);
    await pass();
    await back();
    expect(screen.getByText('38.599,00 lei')).toBeInTheDocument();
  });
});

describe('fereastra de acceptare: ce era in memorie de dinainte sa se deschida', () => {
  /** pana vine raspunsul serverului spune doar ca verifica: nici suma, nici „versiune noua”, nici „a expirat”, nici eroarea de data trecuta */
  const onlyChecks = () => {
    expect(win().getByText(Q.acceptConfirmLoading)).toBeInTheDocument();
    expect(screen.getByRole('dialog')).not.toHaveTextContent(/\d lei/);
    expect(win().queryByText(Q.acceptVersionChanged)).toBeNull();
    expect(win().queryByRole('alert')).toBeNull();
    // oferta de pe card are rubrica de TVA: nu intreba firma despre el
    expect(win().queryByText(Q.acceptConfirmVatHint)).toBeNull();
    expect(yes()).toBeDisabled();
  };
  /** oferta pe care cardul o arata deja: fara anunt si fara alta asteptare */
  const offers = (sum: string) => {
    expect(screen.getByRole('dialog')).toHaveTextContent(sum);
    expect(win().queryByText(Q.acceptVersionChanged)).toBeNull();
    expect(win().queryByRole('alert')).toBeNull();
    expect(yes()).toBeEnabled();
  };
  const reads = () => vi.mocked(api).mock.calls.filter(([path]) => path === '/client/quotes/q1').length;
  const never = () => new Promise<never>(() => {});

  const askedForChange = async () => {
    server.accept = () => server.quote;
    await showPage();
    fireEvent.click(screen.getByRole('button', { name: Q.requestChange }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Vreau sertare' } });
    fireEvent.click(screen.getByRole('button', { name: Q.sendChangeRequest }));
    await pass();
  };
  const askedForExtension = async () => {
    server.quote = expired();
    server.accept = () => server.quote;
    await showPage();
    fireEvent.click(screen.getByRole('button', { name: Q.requestExtension }));
    await pass();
  };
  const lookedBefore = async () => { await openWindow(); await back(); };
  // la schimbarea firmei cardul ei se demonteaza
  const lookedAway = async () => { await lookedBefore(); cleanup(); await showPage(); };

  it.each([
    ['a cerut o modificare, iar firma a trimis versiunea 2', askedForChange, withV2, '38.599,00 lei'],
    ['a cerut prelungirea, iar firma a prelungit', askedForExtension, quote, '29.766,00 lei'],
    ['mai deschisese fereastra, iar firma a trimis versiunea 2', lookedBefore, withV2, '38.599,00 lei'],
    ['mai deschisese fereastra, s-a dus la alta firma si s-a intors la versiunea 2', lookedAway, withV2, '38.599,00 lei'],
  ])('%s: pana la raspuns doar verifica, apoi arata oferta de acum', async (_name, before, now, sum) => {
    await before();
    server.quote = now();
    await live();
    const already = reads();
    let answer!: () => void;
    server.read = async () => { await new Promise<void>((r) => { answer = r; }); return server.quote as never; };
    fireEvent.click(card()!);
    await pass(2_500);
    onlyChecks();
    await act(async () => { answer(); });
    await pass();
    offers(sum);
    expect(reads()).toBe(already + 1);
  });

  it('raspunsul nu vine: ramane motivul, fara suma veche; la urmatoarea deschidere verifica din nou, fara motivul de data trecuta', async () => {
    await lookedBefore();
    server.quote = withV2();
    await live();
    server.read = () => Promise.reject(new ApiError('INTERNAL_ERROR', 500, ''));
    fireEvent.click(card()!);
    await pass();
    expect(reason()).toHaveTextContent(Q.apiErrors.INTERNAL_ERROR);
    expect(screen.getByRole('dialog')).not.toHaveTextContent(/\d lei/);
    expect(win().queryByText(Q.acceptVersionChanged)).toBeNull();
    expect(yes()).toBeDisabled();
    await back();
    server.read = never;
    fireEvent.click(card()!);
    await pass(2_500);
    onlyChecks();
  });

  it('telefonul e fara retea: verifica pana revine, nu ofera ce era in memorie', async () => {
    await lookedBefore();
    server.quote = withV2();
    await live();
    act(() => onlineManager.setOnline(false));
    fireEvent.click(card()!);
    await pass(2_500);
    onlyChecks();
    act(() => onlineManager.setOnline(true));
    await pass();
    offers('38.599,00 lei');
  });
});

describe('fereastra de acceptare: acceptata', () => {
  const accepted = () => quote({ status: 'ACCEPTED', acceptedVersionId: 'v1', acceptedAt: '2026-12-28T12:00:00Z' });

  it('recitirile nu mai vin: pagina devine comanda din raspunsul serverului, fara sa mai ofere acceptarea', async () => {
    server.accept = () => { server.read = () => new Promise(() => {}); return accepted(); };
    await openWindow();
    await say();
    expect(screen.getByText('Comanda la Firma Beta')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(orderArrival('r1')).toBe('Firma Beta');
    await pass(10_000);
    expect(screen.getByText('Comanda la Firma Beta')).toBeInTheDocument();
  });

  it('o recitire picata dupa acceptare nu e o eroare a acceptarii', async () => {
    server.hasRequest = false; // cererea nu e in memorie, deci pagina nu trece singura la comanda
    server.accept = () => { server.read = () => Promise.reject(new ApiError('INTERNAL_ERROR', 500, '')); return accepted(); };
    await openWindow();
    await say();
    expect(win().getByRole('button', { name: Q.acceptConfirmPending })).toBeDisabled();
    expect(win().queryByRole('alert')).toBeNull();
    await pass(4_000);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(card()).toBeNull();
  });
});
