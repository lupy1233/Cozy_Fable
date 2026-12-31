import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NextIntlClientProvider } from 'next-intl';
import type { ChatThreadDto, ClientFulfillmentDto, ExecutionStage, ProjectCaseDto, QuoteDto, QuoteVersionDto, RequestDto } from '@marketplace/shared';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import ro from '../../../messages/ro.json';
import { clearOrderArrival, markOrderArrival } from './order-arrival';
import { isOrderStatus, OrderPage, type OrderPageProps } from './order-page';

// Comanda clientului, dupa acceptare: titlul, propozitia si butonul fiecarei stari trebuie sa fie adevarate, iar vestea
// „Ai ales oferta…” se spune o singura data, la venirea din fereastra de acceptare.

const s = vi.hoisted(() => ({
  order: null as unknown,
  projectCase: null as unknown,
  review: null as unknown,
  warranty: null as unknown,
  clarifications: [] as unknown[],
  confirm: vi.fn(),
  open: vi.fn(),
  respond: vi.fn(),
}));
const mutation = (mutate = vi.fn()) => ({ mutate, mutateAsync: vi.fn(), reset: vi.fn(), isPending: false, isError: false, error: null });

vi.mock('@/hooks/use-fulfillment', () => ({
  useClientFulfillment: () => ({ data: s.order, isPending: false, isLoading: false, isError: false }),
  useProjectCase: () => ({ data: s.projectCase, isPending: false, isLoading: false }),
  useReview: () => ({ data: s.review, isPending: false, isLoading: false }),
  useWarrantyWindow: () => ({ data: s.warranty, isPending: false }),
  useConfirmDelivery: () => mutation(s.confirm),
  useCreateReview: () => mutation(),
  useOpenProjectCase: () => mutation(s.open),
  useOpenWarrantyCase: () => mutation(),
  useRespondProjectCase: () => mutation(s.respond),
}));
vi.mock('@/hooks/use-quotes', () => ({ useQuoteScene3d: () => ({ data: null, isPending: true, isError: false, refetch: vi.fn() }) }));
vi.mock('@/hooks/use-claims-lifecycle', () => ({
  useClientClarifications: () => ({ data: s.clarifications }),
  useAnswerClarification: () => mutation(),
}));
vi.mock('@/hooks/use-chat', () => ({
  useMessages: () => ({ data: [], isPending: false, isSuccess: true }),
  useSendMessage: () => mutation(),
  useUploadChatAttachment: () => mutation(),
  useMarkThreadRead: () => mutation(),
}));

const ALL: ExecutionStage[] = ['MEASUREMENTS', 'CONTRACT', 'PRODUCTION', 'INSTALLATION'];
const order = (done: ExecutionStage[] = [], over: Partial<ClientFulfillmentDto> = {}): ClientFulfillmentDto =>
  ({
    requestId: 'r1',
    acceptedAt: '2026-11-10T10:00:00Z',
    deliveredAt: null,
    completedAt: null,
    autoCompleteAt: null,
    company: { name: 'Firma Alfa', cui: '000', addressText: 'Strada 1', city: 'Cluj-Napoca', county: 'Cluj' },
    contact: { name: 'Ion Test', email: 'ion@example.test', phone: '+40700000000' },
    stages: ALL.map((stage) => ({ stage, done: done.includes(stage), completedAt: done.includes(stage) ? '2026-11-12T10:00:00Z' : null, completedByName: null })),
    ...over,
  }) as ClientFulfillmentDto;

const version = (over: Partial<QuoteVersionDto> = {}): QuoteVersionDto =>
  ({
    id: 'v1', version: 1, isExtra: false, price: 10000, designFee: null, currency: 'RON', priceRon: 10000, priceEur: 2000, designFeeRon: null,
    designFeeEur: null, total: 10000, totalRon: 10000, totalEur: 2000, deliveryTerm: null, deliveryDate: null, warranty: null, description: 'x',
    validUntil: '2026-12-01T10:00:00.000Z', isExpired: false, validityExtensionsUsed: 0, extensionRequestedAt: null, createdByUserId: 'u',
    sentAt: '2026-11-10T10:00:00.000Z', changeRequest: null, attachments: [], roomPrices: [], vatMode: 'VAT_INCLUDED', deliveryTermValue: 6,
    deliveryTermUnit: 'WEEKS', warrantyMonths: 24, includesTransport: true, includesAssembly: true, designIncludes: null, vatRatePercent: 21,
    priceWithVat: 10000, totalWithVat: 10000, deliveryWorkingDays: 30, has3d: false, ...over,
  }) as QuoteVersionDto;

const quote = (v: Partial<QuoteVersionDto> = {}): QuoteDto =>
  ({
    id: 'q1', claimSlotId: 's1', requestId: 'r1', companyId: 'c1', companyName: 'Firma Alfa', currency: 'RON', status: 'ACCEPTED',
    extraVersionsCount: 0, versionsUsed: 1, versionLimitReached: false, eurRonRate: 5, eurRonRateDate: null, versions: [version(v)],
    consultationInvites: [], createdAt: '2026-11-10T10:00:00.000Z', acceptedAt: '2026-11-10T10:00:00.000Z', acceptedVersionId: 'v1',
    declinedAt: null, declineReason: null, declineNote: null, changeRequests: [],
  }) as unknown as QuoteDto;

const thread = (over: Partial<ChatThreadDto> = {}): ChatThreadDto =>
  ({ id: 't1', requestId: 'r1', claimSlotId: 's1', companyName: 'Firma Alfa', readOnly: false, unreadCount: 0, lastMessage: null, createdAt: '2026-11-01T10:00:00Z', ...over }) as ChatThreadDto;

const request = (status: RequestDto['status']): RequestDto =>
  ({ id: 'r1', status, title: 'Bucătăria mea', city: 'Cluj-Napoca', rooms: [{ id: 'room1', roomType: 'KITCHEN' }], cancelledAt: null }) as unknown as RequestDto;

const report = (over: Partial<ProjectCaseDto>): ProjectCaseDto =>
  ({
    id: 'c1', requestId: 'r1', openedBy: 'CLIENT', reason: 'OTHER', note: 'Lipsește un raft', status: 'OPEN', response: null, responseNote: null,
    respondedAt: null, resolutionNote: null, resolvedAt: null, createdAt: '2026-11-20T10:00:00Z', ...over,
  }) as ProjectCaseDto;

function view(props: Partial<OrderPageProps> & { status?: RequestDto['status'] } = {}) {
  const { status = 'ACCEPTED', ...over } = props;
  const all: OrderPageProps = {
    request: request(status),
    quote: quote(),
    thread: thread(),
    offer: <p>documentul ofertei</p>,
    others: null,
    ...over,
  };
  const ui = (p: OrderPageProps) => (
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
        <main>
          <OrderPage {...p} />
        </main>
      </NextIntlClientProvider>
    </QueryClientProvider>
  );
  const r = render(ui(all));
  return { ...r, update: (p: Partial<OrderPageProps>) => r.rerender(ui({ ...all, ...p })) };
}

const scrolled = vi.fn();
beforeAll(() => {
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
  Element.prototype.scrollIntoView = scrolled;
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
});
beforeEach(() => {
  vi.clearAllMocks();
  clearOrderArrival();
  Object.assign(s, { order: order(), projectCase: null, review: null, warranty: null, clarifications: [] });
});

const now = ro.Fulfillment.order.now;
const h1 = () => screen.getByRole('heading', { level: 1 });

describe('isOrderStatus', () => {
  it('comanda = de la acceptare incolo, cu tot cu anularea', () => {
    expect((['ACCEPTED', 'IN_EXECUTION', 'DELIVERED_BY_COMPANY', 'COMPLETED', 'DISPUTED', 'CANCELLED'] as const).every(isOrderStatus)).toBe(true);
    expect((['DRAFT', 'IN_MARKETPLACE', 'CLAIMED_PARTIAL', 'CLAIMED_FULL', 'OFFERS_RECEIVED', 'NEGOTIATION', 'EXPIRED'] as const).some(isOrderStatus)).toBe(false);
  });
});

describe('OrderPage — venirea dupa acceptare', () => {
  it('sus, cu citirea pe titlu si vestea intr-un role=status, o singura data', () => {
    vi.useFakeTimers();
    try {
      markOrderArrival('r1', 'Firma Alfa');
      const { unmount } = view();
      expect(h1()).toHaveTextContent('Comanda ta la Firma Alfa');
      expect(screen.getByRole('status')).toHaveTextContent('Ai ales oferta. Firma a fost anunțată.');
      expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'instant' });
      act(() => void vi.advanceTimersByTime(100));
      expect(document.activeElement).toBe(h1());
      unmount();
      view();
      expect(screen.getByRole('status')).toBeEmptyDOMElement();
    } finally {
      vi.useRealTimers();
    }
  });

  it('cererea s-a improspatat inaintea ofertelor: numele firmei e deja in titlu', () => {
    s.order = null;
    markOrderArrival('r1', 'Firma Alfa');
    view({ quote: null, thread: null, offer: null });
    expect(h1()).toHaveTextContent('Comanda ta la Firma Alfa');
  });

  it('o intrare obisnuita pe pagina: fara veste, fara derulare, fara mutarea focusului', () => {
    view();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(window.scrollTo).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(document.body);
  });
});

describe('OrderPage — in lucru', () => {
  it('spune etapa care urmeaza si duce la conversatia cu firma, direct in camp', () => {
    s.order = order(['MEASUREMENTS', 'CONTRACT']);
    view({ status: 'IN_EXECUTION', thread: thread({ unreadCount: 2 }) });
    expect(screen.getByText(now.PRODUCTION.title)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Scrie-i firmei.*2 mesaje noi/ }));
    expect(screen.getByRole('textbox', { name: 'Mesaj către Firma Alfa' })).toHaveFocus();
    const step = screen.getByText('Producție').closest('li');
    expect(step).toHaveAttribute('aria-current', 'step');
  });

  it('conversatia inchisa de firma: butonul devine telefon, fara telefon e-mail', () => {
    const closed = thread({ readOnly: true });
    const { unmount } = view({ thread: closed });
    expect(screen.queryByRole('button', { name: /Scrie-i firmei/ })).toBeNull();
    expect(screen.getByRole('link', { name: 'Sună' })).toHaveAttribute('href', 'tel:+40700000000');
    unmount();
    s.order = order([], { contact: { name: 'Ion Test', email: 'ion@example.test', phone: null } } as Partial<ClientFulfillmentDto>);
    view({ thread: closed });
    expect(screen.getByRole('link', { name: 'Scrie un e-mail' })).toHaveAttribute('href', 'mailto:ion@example.test');
  });

  it('capul paginii spune si cand ajunge, cu cuvintele ofertei', () => {
    const { unmount } = view({ status: 'IN_EXECUTION', quote: quote({ deliveryDate: '2099-01-15' }) });
    expect(screen.getByText('Livrare: 15 ianuarie 2099, data din ofertă')).toBeInTheDocument();
    unmount();
    view({ status: 'IN_EXECUTION' });
    expect(screen.getByText('Livrare: 6 săptămâni, termenul din ofertă')).toBeInTheDocument();
  });

  it('data livrarii a trecut: se spune in cap, pe drum si pe acord', () => {
    view({ status: 'IN_EXECUTION', quote: quote({ deliveryDate: '2020-01-15' }) });
    expect(screen.getByText(now.OVERDUE.title)).toBeInTheDocument();
    expect(screen.getByText('15 ianuarie 2020, data din ofertă, a trecut')).toBeInTheDocument();
    expect(screen.getByText('Termen depășit')).toBeInTheDocument();
  });

  it('raportul firmei: e randul clientului, iar raportul sta inaintea etapelor', () => {
    s.projectCase = report({ openedBy: 'COMPANY', reason: 'CLIENT_UNRESPONSIVE' as ProjectCaseDto['reason'] });
    view({ status: 'IN_EXECUTION' });
    expect(screen.getByText('E rândul tău')).toBeInTheDocument();
    expect(screen.getByText(now.ANSWER.title)).toBeInTheDocument();
    expect(screen.getByText(ro.Fulfillment.clientSummary.reported.CLIENT_UNRESPONSIVE)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Vezi raportul' }));
    expect(scrolled).toHaveBeenCalled();
    const stages = screen.getByRole('heading', { name: 'Cum avansează comanda' });
    expect(screen.getByText(/Lipsește un raft/).compareDocumentPosition(stages) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('raportul firmei: a continua e butonul principal; acordul cu anularea cere inca o confirmare', () => {
    s.projectCase = report({ openedBy: 'COMPANY', reason: 'MUTUAL_CANCEL_REQUEST' as ProjectCaseDto['reason'], note: null });
    view({ status: 'IN_EXECUTION' });
    const box = within(screen.getByRole('region', { name: 'Vrei să continui comanda?' }));
    expect(box.getByText('Cere anularea de comun acord.')).toBeInTheDocument();
    fireEvent.click(box.getByRole('button', { name: 'Sunt de acord cu anularea' }));
    expect(s.respond).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Da, sunt de acord' }));
    expect(s.respond.mock.calls[0]![0]).toEqual({ confirmCancel: true, note: undefined });
  });

  it('a raspuns ca vrea sa continue: apare schimbul de mesaje, fara butoane', () => {
    s.projectCase = report({ openedBy: 'COMPANY', reason: 'OTHER', response: 'CONTESTED', respondedAt: '2026-11-21T10:00:00Z' });
    view({ status: 'IN_EXECUTION' });
    expect(screen.getByText(now.ANSWERED.title)).toBeInTheDocument();
    const box = within(screen.getByRole('region', { name: 'Raportul firmei' }));
    expect(box.getByText('Vreau să continui comanda')).toBeInTheDocument();
    expect(box.queryByRole('button')).toBeNull();
  });

  it('„Comanda s-a blocat?”: inchisa la inceput, cere motiv si confirmare', () => {
    view({ status: 'IN_EXECUTION' });
    const toggle = screen.getByRole('button', { name: 'Comanda s-a blocat?' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Trimite raportul' })).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: 'Firma nu mai răspunde' }));
    fireEvent.click(screen.getByRole('button', { name: 'Trimite raportul' }));
    expect(s.open).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Trimite raportul' }));
    expect(s.open.mock.calls[0]![0]).toEqual({ reason: 'FIRM_UNRESPONSIVE', note: undefined });
  });

  it('intrebarile ramase de la firmele nealese nu mai cer raspuns; cele raspunse raman de citit', () => {
    const q = (over: object) => ({ id: 'x', claimSlotId: 's2', questionText: 'Q', answerText: null, status: 'PENDING', answeredAt: null, createdAt: '2026-11-02T10:00:00Z', companyName: 'Firma Beta', ...over });
    s.clarifications = [q({ id: '1', questionText: 'Aveți gaz?' }), q({ id: '2', questionText: 'Ce înălțime are?', status: 'ANSWERED', answerText: '2,6 m', answeredAt: '2026-11-03T10:00:00Z' })];
    view();
    expect(screen.queryByText('Aveți gaz?')).toBeNull();
    expect(screen.getByText('Ce înălțime are?')).toBeInTheDocument();
  });

  it('intrebarea deschisa a firmei alese sta sus, inaintea etapelor', () => {
    s.clarifications = [{ id: '1', claimSlotId: 's1', questionText: 'Ce fel de cuptor aveți?', answerText: null, status: 'PENDING', answeredAt: null, createdAt: '2026-11-02T10:00:00Z', companyName: 'Firma Alfa' }];
    view();
    const question = screen.getByText('Ce fel de cuptor aveți?');
    const track = screen.getByRole('heading', { name: 'Cum avansează comanda' });
    expect(question.compareDocumentPosition(track) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('OrderPage — intrebarile de dinaintea ofertei', () => {
  const asked = { claimSlotId: 's1', answerText: null, status: 'PENDING', answeredAt: null, createdAt: '2026-11-02T10:00:00Z', companyName: 'Firma Alfa' };
  beforeEach(() => {
    s.clarifications = [
      { ...asked, id: '1', questionText: 'Ce fel de cuptor aveți?' },
      { ...asked, id: '2', questionText: 'Ce înălțime are?', status: 'ANSWERED', answerText: '2,6 m', answeredAt: '2026-11-03T10:00:00Z' },
    ];
  });

  it.each(['ACCEPTED', 'IN_EXECUTION'] as const)('%s: firma aleasa inca asteapta raspunsul', (status) => {
    view({ status });
    expect(screen.getByRole('heading', { name: ro.Lifecycle.clientClarificationsTitle })).toBeInTheDocument();
    expect(screen.getByText('Ce fel de cuptor aveți?')).toBeInTheDocument();
  });

  it.each(['DELIVERED_BY_COMPANY', 'COMPLETED', 'DISPUTED', 'CANCELLED'] as const)('%s: intrebarea ramasa nu mai cere nimic; ce s-a raspuns ramane de citit', (status) => {
    view({ status });
    expect(screen.queryByRole('heading', { name: ro.Lifecycle.clientClarificationsTitle })).toBeNull();
    expect(screen.queryByText('Ce fel de cuptor aveți?')).toBeNull();
    expect(screen.queryByRole('button', { name: ro.Lifecycle.sendAnswer })).toBeNull();
    expect(screen.getByText('Ce înălțime are?')).toBeInTheDocument();
  });
});

describe('OrderPage — livrata', () => {
  beforeEach(() => {
    s.order = order(ALL, { deliveredAt: '2026-12-01T10:00:00Z', autoCompleteAt: '2026-12-08T10:00:00Z' });
  });

  it('confirmarea e butonul principal, cu ce e de verificat si data finalizarii automate', () => {
    view({ status: 'DELIVERED_BY_COMPANY' });
    expect(screen.getAllByRole('button', { name: 'Confirmă livrarea' })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Am o problemă' })).toBeInTheDocument();
    expect(screen.getByText(/se finalizează automat pe 8 decembrie 2026/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Înainte să confirmi, verifică' })).toBeInTheDocument();
    expect(screen.getByText('Ușile și sertarele se deschid și se închid bine.')).toBeInTheDocument();
  });

  it('fara montaj in oferta, usile nu se pot incerca inca', () => {
    view({ status: 'DELIVERED_BY_COMPANY', quote: quote({ includesAssembly: false }) });
    expect(screen.queryByText('Ușile și sertarele se deschid și se închid bine.')).toBeNull();
  });

  it('cu raportul clientului deschis: intai vorbeste cu firma, fara data finalizarii automate', () => {
    s.projectCase = report({});
    view({ status: 'DELIVERED_BY_COMPANY' });
    expect(screen.getByText('Problemă raportată')).toBeInTheDocument();
    expect(screen.getByText(/comanda nu se finalizează automat/)).toBeInTheDocument();
    expect(screen.queryByText(/se finalizează automat pe/)).toBeNull();
    expect(screen.getByRole('button', { name: /Scrie-i firmei/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Am o problemă' })).toBeNull();
  });

  it('un raport al firmei ramas fara raspuns: dupa livrare se citeste, nu mai intreaba daca sa continue', () => {
    s.projectCase = report({ openedBy: 'COMPANY', reason: 'CLIENT_UNRESPONSIVE' as ProjectCaseDto['reason'] });
    view({ status: 'DELIVERED_BY_COMPANY' });
    const box = within(screen.getByRole('region', { name: 'Raportul firmei' }));
    expect(box.getByText('Lipsește un raft')).toBeInTheDocument();
    expect(box.queryByRole('button')).toBeNull();
    expect(screen.getByRole('button', { name: 'Confirmă livrarea' })).toBeInTheDocument();
  });

  it.each([null, 'CONTESTED'] as const)('raportul firmei e inca deschis (raspuns: %s): serverul nu primeste altul, deci „Am o problemă” lipseste si din pagina, si din fereastra', (response) => {
    s.projectCase = report({ openedBy: 'COMPANY', reason: 'CLIENT_UNRESPONSIVE' as ProjectCaseDto['reason'], response });
    view({ status: 'DELIVERED_BY_COMPANY' });
    expect(screen.queryByRole('button', { name: 'Am o problemă' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmă livrarea' }));
    const sheet = within(screen.getByRole('dialog'));
    expect(sheet.queryByRole('button', { name: 'Am o problemă' })).toBeNull();
    // nici dupa confirmare nu poate raporta cat raportul firmei e deschis: fereastra nu promite altceva
    expect(sheet.queryByText(ro.Fulfillment.order.confirmLater)).toBeNull();
    fireEvent.click(sheet.getByRole('button', { name: 'Înapoi' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(s.open).not.toHaveBeenCalled();
    expect(s.confirm).not.toHaveBeenCalled();
  });

  it('fara niciun raport, fereastra spune ca si mai tarziu se poate raporta', () => {
    view({ status: 'DELIVERED_BY_COMPANY' });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmă livrarea' }));
    const sheet = within(screen.getByRole('dialog'));
    expect(sheet.getByText(ro.Fulfillment.order.confirmLater)).toBeInTheDocument();
    expect(sheet.getByRole('button', { name: 'Am o problemă' })).toBeInTheDocument();
  });

  it('confirmarea ramane pe loc pana se schimba starea, apoi vestea o spune pagina', () => {
    const { update } = view({ status: 'DELIVERED_BY_COMPANY' });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmă livrarea' }));
    fireEvent.click(screen.getByRole('button', { name: 'Am verificat, confirm livrarea' }));
    act(() => s.confirm.mock.calls[0]![1].onSuccess());
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    s.order = order(ALL, { deliveredAt: '2026-12-01T10:00:00Z', completedAt: '2026-12-02T10:00:00Z' });
    update({ request: request('COMPLETED') });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('Ai confirmat livrarea.');
    // vestea tine loc de eticheta „Finalizată”
    expect(screen.queryByText('Finalizată')).toBeNull();
    expect(screen.getByText(now.REVIEW.title)).toBeInTheDocument();
  });

  it('confirma desi raportul lui e inca deschis: eticheta „Problemă raportată” ramane', () => {
    s.projectCase = report({});
    const { update } = view({ status: 'DELIVERED_BY_COMPANY' });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmă livrarea' }));
    fireEvent.click(screen.getByRole('button', { name: 'Am verificat, confirm livrarea' }));
    act(() => s.confirm.mock.calls[0]![1].onSuccess());
    update({ request: request('COMPLETED') });
    expect(screen.getByRole('status')).toHaveTextContent('Ai confirmat livrarea.');
    expect(screen.getByText('Problemă raportată')).toBeInTheDocument();
  });
});

describe('OrderPage — dupa finalizare', () => {
  beforeEach(() => {
    s.order = order(ALL, { deliveredAt: '2026-12-01T10:00:00Z', completedAt: '2026-12-02T10:00:00Z' });
    s.warranty = { open: true, endsAt: '2028-12-02T10:00:00Z' };
  });

  it('recenzia trimisa se vede, nu se mai cere', () => {
    s.review = { rating: 5, comment: 'Totul bine.' };
    view({ status: 'COMPLETED' });
    expect(screen.getByText(now.COMPLETED.title)).toBeInTheDocument();
    expect(screen.getByText('5 din 5 stele')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Trimite recenzia' })).toBeNull();
    // finalizarea poate fi si automata: nu spunem ca a confirmat-o el
    expect(screen.queryByText('Ai confirmat livrarea.')).toBeNull();
  });

  // „o raportezi de pe pagina aceasta” trimite la „Raportează o problemă”: apar impreuna sau deloc
  const later = new RegExp(now.COMPLETED.body);
  const theirs = { openedBy: 'COMPANY', reason: 'CLIENT_UNRESPONSIVE' as ProjectCaseDto['reason'] } as const;

  it.each([
    ['fara niciun raport', null],
    ['raportul firmei, inchis de echipa', report({ ...theirs, status: 'DISMISSED', resolvedAt: '2026-11-25T10:00:00Z' })],
  ])('%s: capul paginii spune ca o problema se raporteaza de aici, iar butonul e pe pagina', (_what, projectCase) => {
    s.review = { rating: 5, comment: null };
    s.projectCase = projectCase;
    view({ status: 'COMPLETED' });
    expect(screen.getByText(later)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Raportează o problemă' })).toBeInTheDocument();
  });

  it('raportul firmei e inca deschis: serverul nu primeste altul, deci nici capul paginii nu promite asta', () => {
    s.review = { rating: 5, comment: null };
    s.projectCase = report(theirs);
    view({ status: 'COMPLETED' });
    expect(screen.getByText(now.COMPLETED.title)).toBeInTheDocument();
    expect(screen.getByText('Finalizată pe 2 decembrie 2026.')).toBeInTheDocument();
    expect(screen.queryByText(later)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Raportează o problemă' })).toBeNull();
    expect(screen.getByText(ro.Fulfillment.apiErrors.PROJECT_CASE_ALREADY_OPEN)).toBeInTheDocument();
  });

  it('disputa si, in acelasi timp, un raport al lui: se vad amandoua', () => {
    s.review = { rating: 2, comment: null, disputed: true };
    s.projectCase = report({});
    view({ status: 'DISPUTED' });
    expect(screen.getByText(now.DISPUTED.title)).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Raportul tău' })).getByText('Lipsește un raft')).toBeInTheDocument();
  });

  it('disputa: „în analiză” doar cat comanda e in disputa', () => {
    s.review = { rating: 1, comment: null, disputed: true };
    const { unmount } = view({ status: 'DISPUTED' });
    expect(screen.getByText(now.DISPUTED.title)).toBeInTheDocument();
    unmount();
    view({ status: 'COMPLETED' });
    expect(screen.queryByText(now.DISPUTED.title)).toBeNull();
  });

  it('raport in garantie deschis: recenzia ramane de facut, mai jos', () => {
    s.projectCase = report({ reason: 'WARRANTY_CLAIM' as ProjectCaseDto['reason'] });
    view({ status: 'COMPLETED' });
    expect(screen.getByText(now.REPORTED.title)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Raportează o problemă' })).toBeNull();
    expect(screen.getByRole('heading', { name: now.REVIEW.title })).toBeInTheDocument();
  });

  it('anulata: spune asta si nu mai cere nimic', () => {
    view({ status: 'CANCELLED', thread: thread({ readOnly: true }) });
    expect(screen.getByText(ro.Fulfillment.projectCase.cancelledTitle)).toBeInTheDocument();
    expect(within(h1().closest('header') ?? document.body).queryByRole('button', { name: /Scrie-i|Confirmă/ })).toBeNull();
  });
});

describe('OrderPage — oferta aleasa si celelalte', () => {
  it('acordul e pe scurt; oferta intreaga se deschide la cerere', () => {
    view();
    expect(screen.getByText('10.000,00 lei')).toBeInTheDocument();
    expect(screen.queryByText('documentul ofertei')).toBeNull();
    const toggle = screen.getByRole('button', { name: 'Vezi oferta completă' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(within(screen.getByRole('region', { name: 'Oferta de la Firma Alfa' })).getByText('documentul ofertei')).toBeInTheDocument();
    expect(scrolled).toHaveBeenCalled();
  });

  it('celelalte oferte exista doar cat pliul e deschis; pentru firma aleasa duc sus', () => {
    const renderOthers = vi.fn((go: { offer: () => void }) => (
      <button type="button" onClick={go.offer}>
        oferta firmei alese
      </button>
    ));
    view({ others: { offers: 3, render: renderOthers } });
    expect(renderOthers).not.toHaveBeenCalled();
    const fold = screen.getByText('Vezi toate ofertele primite (3)').closest('details')!;
    fold.open = true;
    fireEvent(fold, new Event('toggle'));
    fireEvent.click(screen.getByRole('button', { name: 'oferta firmei alese' }));
    expect(screen.getByText('documentul ofertei')).toBeInTheDocument();
  });

  it('o singura oferta primita: pliul se numeste dupa ce contine, conversatiile cu celelalte firme', () => {
    view({ others: { offers: 1, render: () => null } });
    expect(screen.getByText('Conversațiile cu celelalte firme')).toBeInTheDocument();
    expect(screen.queryByText(/Vezi toate ofertele primite/)).toBeNull();
  });

  it('mesajul nou al unei firme nealese se vede pe pliul inchis; dupa ce e citit, semnul dispare', () => {
    const others = { offers: 2, unread: 1, render: () => null };
    const { update } = view({ others });
    const fold = screen.getByText('Vezi toate ofertele primite (2)').closest('summary')!;
    expect(fold).toHaveTextContent('un mesaj nou');
    update({ others: { ...others, unread: 3 } });
    expect(fold).toHaveTextContent('3 mesaje noi');
    update({ others: { ...others, unread: 0 } });
    expect(fold).not.toHaveTextContent(/mesaj/);
  });

  it('ofertele nu s-au incarcat: comanda ramane, cu reincercare', () => {
    const onRetry = vi.fn();
    view({ quote: null, thread: null, offer: null, loadFailed: true, onRetry });
    expect(h1()).toHaveTextContent('Comanda ta la Firma Alfa');
    fireEvent.click(screen.getByRole('button', { name: 'Reîncearcă' }));
    expect(onRetry).toHaveBeenCalled();
  });
});
