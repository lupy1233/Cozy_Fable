import { fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { QuoteDto, QuoteVersionDto } from '@marketplace/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ro from '../../../messages/ro.json';
import { ApiError } from '@/lib/api';
import { ClientOffer, type ClientOfferProps } from './client-offer';

const Q = ro.Quotes;
const idle = { isPending: false, isError: false, isSuccess: false, error: null as unknown };
const state = vi.hoisted(() => ({ extend: vi.fn(), accept: [] as { open: boolean; others?: number }[], extension: {}, change: {} }));
vi.mock('@/hooks/use-quotes', () => ({
  useRequestChange: () => ({ mutate: vi.fn(), ...idle, ...state.change }),
  useRequestExtension: () => ({ mutate: state.extend, ...idle, ...state.extension }),
}));
vi.mock('./accept-offer-dialog', () => ({
  AcceptOfferDialog: (p: { open: boolean; others?: number }) => { state.accept.push({ open: p.open, others: p.others }); return p.open ? <div role="dialog" /> : null; },
}));

const FUTURE = new Date(Date.now() + 10 * 86_400_000).toISOString();
const version = (over: Partial<QuoteVersionDto> = {}): QuoteVersionDto =>
  ({
    id: 'v1', version: 1, isExtra: false, price: 24600, designFee: null, currency: 'RON', priceRon: 24600, priceEur: 4920, designFeeRon: null, designFeeEur: null,
    total: 24600, totalRon: 24600, totalEur: 4920, deliveryTerm: null, deliveryDate: null, warranty: null, description: '', validUntil: FUTURE, isExpired: false,
    sentAt: '2026-12-20T10:00:00.000Z', changeRequest: null, attachments: [], roomPrices: [], vatMode: 'VAT_INCLUDED', vatRatePercent: 21, priceWithVat: 24600, totalWithVat: 24600,
    deliveryTermValue: 8, deliveryTermUnit: 'WEEKS', deliveryWorkingDays: 40, warrantyMonths: 36, includesTransport: true, includesAssembly: true, designIncludes: null, ...over,
  }) as unknown as QuoteVersionDto;
const quote = (over: Partial<QuoteDto> = {}): QuoteDto =>
  ({
    id: 'q1', claimSlotId: 's1', requestId: 'r1', companyId: 'c1', companyName: 'Firma A', currency: 'RON', status: 'SENT', extraVersionsCount: 0, versionsUsed: 1, versionLimitReached: false,
    eurRonRate: 5, eurRonRateDate: null, versions: [version()], consultationInvites: [], createdAt: '2026-12-20T10:00:00.000Z', acceptedAt: null, acceptedVersionId: null,
    declinedAt: null, declineReason: null, declineNote: null, changeRequests: [], ...over,
  }) as unknown as QuoteDto;
const ui = (props: Partial<ClientOfferProps> & { quote: QuoteDto }) => (
  <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
    <ClientOffer includesPaidDesign={false} headingLevel="h2" pendingChange={null} onDecline={() => {}} {...props} />
  </NextIntlClientProvider>
);
const show = (props: Partial<ClientOfferProps> & { quote: QuoteDto }) => render(ui(props));
const vatOnTop = { vatMode: 'VAT_EXCLUDED' as const, priceWithVat: 29766, totalWithVat: 29766 };

describe('ClientOffer — suma si termenii', () => {
  beforeEach(() => { state.extend = vi.fn(); state.accept = []; });

  it('TVA inclus: totalul ofertei o singura data, cu TVA-ul spus dedesubt, fara defalcare inutila', () => {
    show({ quote: quote() });
    expect(screen.getByText(Q.offerTotal)).toBeInTheDocument();
    expect(screen.getAllByText('24.600,00 lei')).toHaveLength(1);
    expect(screen.getByText(Q.vatShown.VAT_INCLUDED)).toBeInTheDocument();
    expect(screen.queryByText(Q.priceBreakdown)).toBeNull();
    expect(screen.getByText('8 săptămâni')).toBeInTheDocument();
    expect(screen.getByText('36 de luni')).toBeInTheDocument();
    expect(screen.getByText(/^Trimisă pe 20 decembrie 2026$/)).toBeInTheDocument();
  });

  it('TVA adaugat peste pret: suma mare e cea cu TVA, iar totalul firmei sta in defalcare', () => {
    show({ quote: quote({ versions: [version(vatOnTop)] }) });
    const hero = screen.getByText(Q.totalWithVat).closest('div')!;
    expect(hero).toHaveTextContent('29.766,00 lei');
    const how = screen.getByRole('region', { name: Q.priceBreakdown });
    expect(within(how).getByText(Q.offerTotal).closest('div')).toHaveTextContent('24.600,00 lei');
    expect(within(how).getByText('Nu include TVA · cu TVA (21%): 29.766,00 lei')).toBeInTheDocument();
    // pe randul ingust al telefonului, „lei” nu ramane singur pe randul urmator (spatiu care nu se rupe)
    expect(how.textContent).toContain('cu TVA (21%): 29.766,00\u00a0lei');
  });

  it('o singura camera cu pretul intregului nu se defalca; doua camere da', () => {
    const room = (id: string, roomType: string, price: number) => ({ requestRoomId: id, roomType, price }) as never;
    const { unmount } = show({ quote: quote({ versions: [version({ roomPrices: [room('r1', 'KITCHEN', 24600)] })] }) });
    expect(screen.queryByText(Q.priceBreakdown)).toBeNull();
    unmount();
    show({ quote: quote({ versions: [version({ roomPrices: [room('r1', 'KITCHEN', 20000), room('r2', 'HALLWAY', 4600)] })] }) });
    const how = screen.getByRole('region', { name: Q.priceBreakdown });
    expect(how).toHaveTextContent('20.000,00 lei');
    expect(how).toHaveTextContent('4.600,00 lei');
  });

  it('oferta veche, fara rubrica de TVA: spune ca nu stim, nu presupune', () => {
    show({ quote: quote({ versions: [version({ vatMode: null, totalWithVat: null, includesTransport: null, includesAssembly: null, deliveryTermValue: null, deliveryTermUnit: null, deliveryTerm: 'aprox. 2 luni de la măsurători' })] }) });
    expect(screen.getByText(Q.vatUnsaid)).toBeInTheDocument();
    expect(screen.queryByText(Q.whatsIncluded)).toBeNull();
    expect(screen.getByText('aprox. 2 luni de la măsurători')).toBeInTheDocument();
  });

  it('proiectarea cu plata: „estimare” langa suma si nota imediat sub ea', () => {
    show({ includesPaidDesign: true, quote: quote({ versions: [version({ designFee: 1500, designFeeRon: 1500, designFeeEur: 300, total: 26100, totalRon: 26100, totalEur: 5220, totalWithVat: 26100, designIncludes: 'Măsurători și randări' })] }) });
    expect(screen.getByText(Q.estimateTag)).toBeInTheDocument();
    expect(screen.getByText(Q.designEstimateNote)).toBeInTheDocument();
    const how = screen.getByRole('region', { name: Q.priceBreakdown });
    expect(within(how).getByText(Q.furnitureEstimate)).toBeInTheDocument();
    expect(how).toHaveTextContent('Măsurători și randări');
  });
});

describe('ClientOffer — ce e inclus, fisiere, pasi', () => {
  beforeEach(() => { state.extend = vi.fn(); state.accept = []; });

  it('montajul neinclus: intrebarea duce la conversatie; cand totul e inclus nu e nimic de intrebat', () => {
    const onAsk = vi.fn();
    const { unmount } = show({ onAsk, quote: quote({ versions: [version({ includesAssembly: false })] }) });
    const included = screen.getByRole('region', { name: Q.whatsIncluded });
    expect(within(included).getAllByRole('listitem').map((l) => l.textContent)).toEqual([Q.includedShown.transportYes, Q.includedShown.assemblyNo]);
    fireEvent.click(within(included).getByRole('button', { name: Q.askPrice }));
    expect(onAsk).toHaveBeenCalledTimes(1);
    unmount();
    show({ onAsk, quote: quote() });
    expect(screen.queryByRole('button', { name: Q.askPrice })).toBeNull();
  });

  it('fisierele: pozele se deschid in pagina, PDF-ul in fila noua, cel fara adresa nu e link', () => {
    const file = (id: string, filename: string, mimeType: string, downloadUrl: string | null) => ({ id, filename, mimeType, downloadUrl }) as never;
    const files = [file('1', 'fata.jpg', 'image/jpeg', '/fata.jpg'), file('2', 'insula.jpg', 'image/jpeg', '/insula.jpg'), file('3', 'plan.pdf', 'application/pdf', '/plan.pdf'), file('4', 'vechi.pdf', 'application/pdf', null)];
    const { unmount } = show({ quote: quote({ versions: [version({ attachments: files })] }) });
    const part = screen.getByRole('region', { name: Q.files });
    expect(within(part).getAllByRole('img').map((i) => i.getAttribute('alt'))).toEqual(['fata.jpg', 'insula.jpg']);
    expect(within(part).getAllByRole('link').map((l) => l.textContent)).toEqual(['plan.pdf']);
    expect(within(part).getByText('vechi.pdf')).toBeInTheDocument();
    unmount();
    // singura poza e deja mare, sus: nu se mai repeta
    show({ hero: <b>mare</b>, quote: quote({ versions: [version({ attachments: [files[0]] })] }) });
    expect(screen.queryByRole('region', { name: Q.files })).toBeNull();
  });

  it('un singur „Acceptă oferta…”, care doar deschide confirmarea; „Mesaje” sta in aceeasi bara', () => {
    show({ quote: quote(), others: 2, chatButton: <button type="button">Mesaje</button> });
    const accept = screen.getByRole('button', { name: Q.accept });
    const bar = accept.closest('[data-sticky-action-bar]')!;
    expect(within(bar as HTMLElement).getByRole('button', { name: 'Mesaje' })).toBeInTheDocument();
    expect(state.accept.at(-1)).toEqual({ open: false, others: 2 });
    fireEvent.click(accept);
    expect(state.accept.at(-1)).toEqual({ open: true, others: 2 });
    expect(screen.getByText(Q.acceptHint)).toBeInTheDocument();
  });

  it('fara alte firme in discutie, textul nu vorbeste despre ele', () => {
    show({ quote: quote(), others: 0 });
    expect(screen.getByText(Q.acceptHintOnly)).toBeInTheDocument();
    expect(screen.queryByText(Q.acceptHint)).toBeNull();
  });

  it('oferta expirata: un singur pas, prelungirea; dupa cerere ramane doar raspunsul', () => {
    const { unmount } = show({ quote: quote({ status: 'EXPIRED', versions: [version({ isExpired: true })] }) });
    expect(screen.getByText(Q.expiredClientHint)).toBeInTheDocument();
    expect(screen.getByText(Q.expiredCanExtend)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: Q.accept })).toBeNull();
    expect(screen.queryByRole('button', { name: Q.decline.open })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: Q.requestExtension }));
    expect(state.extend).toHaveBeenCalledWith('q1');
    unmount();
    show({ quote: quote({ status: 'EXPIRED', versions: [version({ isExpired: true, extensionRequestedAt: '2026-12-26T10:00:00.000Z' } as never)] }) });
    expect(screen.queryByRole('button', { name: Q.requestExtension })).toBeNull();
    expect(screen.getByText(Q.extensionRequested)).toBeInTheDocument();
    // „Poți cere firmei…” ar trimite la un buton care nu mai e
    expect(screen.getByText(Q.expiredClientHint)).toBeInTheDocument();
    expect(screen.queryByText(Q.expiredCanExtend)).toBeNull();
  });

  it('termenul a trecut, dar serverul n-a inchis inca oferta: niciun buton care ar da eroare', () => {
    show({ quote: quote({ versions: [version({ isExpired: true })] }) });
    for (const name of [Q.accept, Q.requestExtension, Q.requestChange, Q.decline.open]) expect(screen.queryByRole('button', { name })).toBeNull();
    expect(screen.getByText(Q.expiredClientHint)).toBeInTheDocument();
    expect(screen.queryByText(Q.expiredCanExtend)).toBeNull();
  });

  it('cele trei variante trimise: se poate accepta, nu se mai pot cere modificari, si textul spune care varianta', () => {
    show({ quote: quote({ versionLimitReached: true, versions: [version({ version: 3 })] }) });
    expect(screen.getByText(Q.limitNoticeClient)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: Q.requestChange })).toBeNull();
    expect(screen.getByRole('button', { name: Q.accept })).toBeInTheDocument();
    expect(screen.getByText(/^Versiunea 3 · Trimisă pe/)).toBeInTheDocument();
  });

  it('firma a incheiat negocierea: nu se mai pot cere modificari (serverul ar refuza), dar se poate accepta sau refuza', () => {
    show({ quote: quote(), negotiationEnded: true });
    expect(screen.queryByRole('button', { name: Q.requestChange })).toBeNull();
    expect(screen.queryByText(Q.changeIntro)).toBeNull();
    expect(screen.getByRole('button', { name: Q.accept })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: Q.decline.open })).toBeInTheDocument();
  });

  it('oferta acceptata sau retrasa: nimic de apasat', () => {
    const { unmount } = show({ quote: quote({ status: 'ACCEPTED', acceptedAt: '2026-12-22T10:00:00.000Z' }) });
    expect(screen.getByText('Acceptată pe 22 decembrie 2026')).toBeInTheDocument();
    expect(document.querySelector('[data-sticky-action-bar]')).toBeNull();
    unmount();
    show({ quote: quote({ status: 'WITHDRAWN' }) });
    expect(screen.getByText(Q.inactiveNote)).toBeInTheDocument();
    expect(document.querySelector('[data-sticky-action-bar]')).toBeNull();
  });
});

// Butonul sta in bara lipita de marginea ecranului, raspunsul departe de el: vine in ecran si primeste focusul
describe('ClientOffer — raspunsul la cererea de prelungire', () => {
  const moved: { text: string; to: unknown }[] = [];
  const lapsed = (over: Partial<QuoteVersionDto> = {}) => quote({ status: 'EXPIRED', versions: [version({ isExpired: true, ...over })] });
  beforeEach(() => {
    moved.length = 0;
    Element.prototype.scrollIntoView = function (this: Element, to: unknown) { moved.push({ text: this.textContent ?? '', to }); } as never;
  });
  afterEach(() => {
    state.extension = {};
    state.change = {};
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  });

  it.each([
    ['fara retea', new TypeError('Failed to fetch'), Q.apiErrors.INTERNAL_ERROR],
    ['refuzata de server', new ApiError('QUOTE_EXTENSION_NOT_REQUESTABLE', 409, ''), Q.apiErrors.QUOTE_EXTENSION_NOT_REQUESTABLE],
  ])('%s: motivul se vede, si la a doua incercare', (_name, error, text) => {
    const { rerender } = show({ quote: lapsed() });
    expect(moved).toHaveLength(0);
    state.extension = { isError: true, error };
    rerender(ui({ quote: lapsed() }));
    const why = screen.getByRole('alert');
    expect(why).toHaveTextContent(text);
    expect(moved).toEqual([{ text: expect.stringContaining(text), to: { block: 'center' } }]);
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement).toContainElement(why);
    state.extension = { isPending: true };
    rerender(ui({ quote: lapsed() }));
    expect(screen.queryByRole('alert')).toBeNull();
    state.extension = { isError: true, error };
    rerender(ui({ quote: lapsed() }));
    expect(moved).toHaveLength(2);
  });

  it('a mers: „Ai cerut prelungirea” vine in ecran', () => {
    const { rerender } = show({ quote: lapsed() });
    state.extension = { isSuccess: true };
    rerender(ui({ quote: lapsed({ extensionRequestedAt: '2026-12-28T10:00:00.000Z' }) }));
    expect(moved).toEqual([{ text: expect.stringContaining(Q.extensionRequested), to: { block: 'center' } }]);
    expect(document.activeElement).toContainElement(screen.getByText(Q.extensionRequested));
  });

  it('deschisa alta data, cu cererea facuta demult: pagina nu sare', () => {
    show({ quote: lapsed({ extensionRequestedAt: '2026-12-26T10:00:00.000Z' }) });
    expect(screen.getByText(Q.extensionRequested)).toBeInTheDocument();
    expect(moved).toHaveLength(0);
  });

  it('cererea de modificare fara retea: motivul apare in formular', () => {
    state.change = { isError: true, error: new TypeError('Failed to fetch') };
    show({ quote: quote() });
    fireEvent.click(screen.getByRole('button', { name: Q.requestChange }));
    const reason = screen.getByRole('alert');
    expect(reason).toHaveTextContent(Q.apiErrors.INTERNAL_ERROR);
    // deasupra butonului apasat: sub el, pe telefon, ar intra sub bara lipita de ecran
    expect(reason.compareDocumentPosition(screen.getByRole('button', { name: Q.sendChangeRequest })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
