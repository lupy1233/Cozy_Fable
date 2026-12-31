import { StrictMode } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../../../messages/en.json';
import { leavePublishNotice, PUBLISH_NOTICE_KEY, PUBLISH_NOTICE_TTL_MS } from '@/components/configurator/publish-notice';
import { defaultPieceConfig } from '@marketplace/shared';
import { ApiError } from '@/lib/api';
import RequestDetailPage from './page';

// E-client-3: repostul nu mai depinde de un token local; dupa un repost folosit,
// explicatie + link catre o cerere noua in locul butonului.
const state = vi.hoisted(() => ({
  request: null as unknown,
  priceRange: undefined as unknown,
  repost: { mutate: vi.fn(), isPending: false, isSuccess: false, error: null as unknown },
  repostId: '' as string,
  toastSuccess: vi.fn(),
  fulfillment: null as unknown,
  requestError: null as unknown,
  // f3: plasa de siguranta (401 + „cine sunt eu” esuat → login)
  meError: false,
  toLogin: vi.fn(),
  // e4: stergerea cu dialogul aplicatiei
  del: { mutate: vi.fn(), reset: vi.fn(), isPending: false, error: null as unknown },
  replace: vi.fn(),
  push: vi.fn(),
  // „viitoarea mea mobila”: de aici isi ia pagina propozitia de sus (undefined = inca nu a sosit)
  quotes: undefined as unknown,
  quotesLoading: false,
  questions: undefined as unknown,
  threads: undefined as unknown,
  review: undefined as unknown,
  report: undefined as unknown,
  warranty: undefined as unknown,
  sendToAll: vi.fn(),
  visibility: undefined as unknown,
  asked: { quotes: [] as string[], questions: [] as string[], review: [] as string[] },
}));
vi.mock('@/hooks/use-auth', () => ({ useMe: () => ({ isError: state.meError, data: undefined }) }));
vi.mock('@/lib/use-login-redirect', () => ({ useLoginRedirect: () => state.toLogin }));
// e1: "Accepted on" vine din panoul de dupa acceptare
vi.mock('@/hooks/use-fulfillment', () => ({
  useClientFulfillment: () => ({ data: state.fulfillment, isPending: false }),
  useReview: (id: string) => {
    state.asked.review.push(id);
    return { data: id ? state.review : undefined };
  },
  useWarrantyWindow: (_id: string, enabled: boolean) => ({ data: enabled ? state.warranty : undefined }),
  useProjectCase: (_id: string, enabled: boolean) => ({ data: enabled ? state.report : undefined }),
}));
// id gol = interogare oprita, exact ca in hookurile adevarate
vi.mock('@/hooks/use-quotes', () => ({
  useRequestQuotes: (id: string) => {
    state.asked.quotes.push(id);
    return { data: id ? state.quotes : undefined, isLoading: !!id && state.quotesLoading };
  },
  useQuoteScene3d: () => ({ data: undefined, isPending: true, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/hooks/use-claims-lifecycle', () => ({
  useClientClarifications: (id: string) => {
    state.asked.questions.push(id);
    return { data: id ? state.questions : undefined };
  },
}));
vi.mock('@/hooks/use-chat', () => ({ useThreads: () => ({ data: state.threads }) }));
vi.mock('@/hooks/use-branded-form', () => ({ useSendToMarketplace: () => ({ mutate: state.sendToAll, reset: vi.fn(), isPending: false, error: null }) }));
vi.mock('@/components/quoting3d', () => ({ Scene3dDialog: ({ title }: { title: string }) => <div role="dialog" aria-label={title} /> }));
vi.mock('@/components/ui/toaster', () => ({ toast: { success: state.toastSuccess } }));

vi.mock('next/navigation', () => ({ useParams: () => ({ id: 'req-1' }) }));
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
  useRouter: () => ({ replace: state.replace, push: state.push }),
}));
vi.mock('@/hooks/use-requests', () => ({
  useRequest: () =>
    state.requestError
      ? { isPending: false, isError: true, error: state.requestError, data: undefined, refetch: vi.fn() }
      : { isPending: false, isError: false, data: state.request },
  useDeleteRequest: () => state.del,
  // E-client-9: cardul "Cine vede cererea" (fara date → nu se randeaza)
  useRequestVisibility: () => ({ data: state.visibility }),
  // OR-8b: intervalul orientativ (implicit lipsa)
  useRequestPriceRange: () => ({ data: state.priceRange }),
  useRepostRequest: (id: string) => {
    state.repostId = id;
    return state.repost;
  },
}));
vi.mock('@/components/configurator/attachment-item', () => ({
  AttachmentThumb: ({ attachment }: { attachment: { id: string } }) => <span data-attachment-thumb={attachment.id} />,
}));
vi.mock('@/components/configurator/room-spec-card', () => ({ RoomSpecCard: () => null, RoomSpecNav: () => null }));
vi.mock('@/components/configurator/request-inspiration-by-room', () => ({ RequestInspirationByRoom: () => null }));
vi.mock('@/components/studio/scene-button', () => ({ StudioScenesButton: () => null }));

function request(over: Record<string, unknown>) {
  return {
    id: 'req-1',
    status: 'EXPIRED',
    repostUsed: false,
    title: 'Bucătărie',
    description: '',
    budgetRange: 'UNDISCLOSED',
    deadlineBucket: null,
    addressText: 'Str. X 1',
    city: 'Cluj-Napoca',
    county: 'Cluj',
    expiresAt: null,
    preClaimEditsUsed: 0,
    postClaimEditsUsed: 0,
    rooms: [],
    attachments: [],
    inspirationPhotoIds: [],
    inspirationPhotos: [],
    studioScenes: [],
    hasOwnProject: false,
    includesPaidDesign: false,
    contactPreferences: [],
    ...over,
  };
}

function renderPage() {
  return render(
    <NextIntlClientProvider locale="en" messages={en}>
      <RequestDetailPage />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  state.repost = { mutate: vi.fn(), isPending: false, isSuccess: false, error: null };
  state.fulfillment = null;
  state.requestError = null;
  state.meError = false;
  state.toLogin = vi.fn();
  state.del = { mutate: vi.fn(), reset: vi.fn(), isPending: false, error: null };
  state.replace = vi.fn();
  state.push = vi.fn();
  state.priceRange = undefined;
  state.quotes = undefined;
  state.quotesLoading = false;
  state.questions = undefined;
  state.threads = undefined;
  state.review = undefined;
  state.report = undefined;
  state.warranty = undefined;
  state.sendToAll = vi.fn();
  state.visibility = undefined;
  state.asked = { quotes: [], questions: [], review: [] };
});

const offerLinks = () => screen.queryAllByRole('link').filter((a) => a.getAttribute('href') === '/requests/req-1/offers');
const quote = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  claimSlotId: `slot-${id}`,
  requestId: 'req-1',
  companyName: `Firma ${id}`,
  status: 'SENT',
  versions: [{ id: `v-${id}`, version: 1, has3d: false, deliveryDate: null }],
  changeRequests: [],
  ...over,
});
const holder = (slot: string, companyName: string, claimedAt: string, over: Record<string, unknown> = {}) => ({
  claimSlotId: slot,
  companyName,
  claimStatus: 'ACTIVE',
  claimedAt,
  contactsVisibleFrom: null,
  ...over,
});
const visibility = (over: Record<string, unknown> = {}) => ({
  requestId: 'req-1',
  projectVisibleInMarketplace: true,
  contactHolders: [],
  marketplaceClosedReason: null,
  pastContactAccess: [],
  coverage: 'COVERED',
  ...over,
});

// OR-8b (D-OR-21): intervalul orientativ apare doar cand serverul trimite unul, cu nota „orientativ”
describe('indicative price range (OR-8b)', () => {
  it('shows the range with the indicative note', () => {
    state.request = request({ status: 'IN_MARKETPLACE' });
    state.priceRange = { range: { low: 12000, high: 19000 }, partial: false };
    renderPage();
    expect(screen.getByText(en.Requests.field.priceRange)).toBeTruthy();
    expect(screen.getByText(en.Requests.field.priceRangeNote)).toBeTruthy();
    expect(document.body.textContent).toMatch(/12,000.*19,000/);
  });

  it('marks a partial range', () => {
    state.request = request({ status: 'IN_MARKETPLACE' });
    state.priceRange = { range: { low: 12000, high: 19000 }, partial: true };
    renderPage();
    expect(document.body.textContent).toContain(en.Requests.field.priceRangePartial);
  });

  it.each([undefined, { range: null, partial: false }])('shows nothing without a range (%o)', (pr) => {
    state.request = request({ status: 'IN_MARKETPLACE' });
    state.priceRange = pr;
    renderPage();
    expect(screen.queryByText(en.Requests.field.priceRange)).toBeNull();
  });
});

// e1: "Expires" doar cat cererea asteapta in piata; dupa acceptare "Accepted on <data>"
describe('request detail expiry and acceptance date (e1)', () => {
  const expiresAt = '2026-12-01T10:00:00Z';

  it('shows "Expires" while the request is in the marketplace', () => {
    state.request = request({ status: 'IN_MARKETPLACE', expiresAt });
    renderPage();
    expect(screen.getByText(en.Requests.expiresAt)).toBeTruthy();
    expect(screen.queryByText(en.Requests.acceptedOn)).toBeNull();
  });

  it.each(['CLAIMED_PARTIAL', 'OFFERS_RECEIVED', 'NEGOTIATION', 'ACCEPTED', 'COMPLETED'])(
    'hides "Expires" in %s',
    (status) => {
      state.request = request({ status, expiresAt });
      renderPage();
      expect(screen.queryByText(en.Requests.expiresAt)).toBeNull();
    },
  );

  it('shows "Accepted on <date>" after acceptance, in the app language', () => {
    state.request = request({ status: 'ACCEPTED', expiresAt });
    state.fulfillment = { requestId: 'req-1', acceptedAt: '2026-11-03T10:00:00Z', stages: [] };
    renderPage();
    expect(screen.getByText(en.Requests.acceptedOn)).toBeTruthy();
    expect(screen.getByText('November 3, 2026')).toBeTruthy();
  });

  it('a 401 keeps the loading state instead of "not found"', () => {
    state.requestError = new ApiError('UNAUTHORIZED', 401, 'unauthorized');
    renderPage();
    expect(screen.queryByText(en.Requests.empty)).toBeNull();
    expect(state.toLogin).not.toHaveBeenCalled();
  });

  it('f3: a 401 with a failed who-am-I goes to login instead of staying on the skeleton', () => {
    state.requestError = new ApiError('UNAUTHORIZED', 401, 'unauthorized');
    state.meError = true;
    renderPage();
    expect(state.toLogin).toHaveBeenCalled();
  });

  it('f4: a missing request says so, with a picture and the way back to the list', () => {
    state.requestError = new ApiError('NOT_FOUND', 404, 'missing');
    renderPage();
    expect(screen.getByText(en.Access.requestNotYours)).toBeTruthy();
    expect(screen.getByRole('link', { name: en.Requests.myRequests }).getAttribute('href')).toBe('/requests');
    expect(document.querySelector('img')).not.toBeNull();
  });

  it('f3: a 404 with a failed who-am-I does not trigger the session safety net', () => {
    state.requestError = new ApiError('NOT_FOUND', 404, 'missing');
    state.meError = true;
    renderPage();
    expect(state.toLogin).not.toHaveBeenCalled();
  });
});

describe('request detail repost section', () => {
  it('shows the hint and the repost button without any local token', () => {
    state.request = request({});
    state.visibility = visibility();
    renderPage();
    expect(screen.getByText(en.Requests.repostHint)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: en.Requests.repost }));
    expect(state.repost.mutate).toHaveBeenCalledTimes(1);
    expect(state.repostId).toBe('req-1');
  });

  it('says so when the repost could not be sent (no network)', () => {
    state.request = request({});
    state.repost = { ...state.repost, error: new TypeError('Failed to fetch') };
    renderPage();
    expect(screen.getByText(en.Requests.apiErrors.INTERNAL_ERROR)).toBeTruthy();
  });

  it('explains a used repost and links to a new request instead of the button', () => {
    state.request = request({ repostUsed: true });
    renderPage();
    expect(screen.getByText(en.Requests.repostUsedNote)).toBeTruthy();
    expect(screen.getByRole('link', { name: en.Requests.repostStartNew }).getAttribute('href')).toBe('/requests/new');
    expect(screen.queryByRole('button', { name: en.Requests.repost })).toBeNull();
  });

  it('keeps the success message after the status leaves EXPIRED', () => {
    state.request = request({ status: 'IN_MARKETPLACE', repostUsed: true });
    state.repost = { ...state.repost, isSuccess: true };
    renderPage();
    expect(screen.getByText(en.Requests.reposted)).toBeTruthy();
    expect(screen.queryByText(en.Requests.repostUsedNote)).toBeNull();
  });

  it('shows nothing for a live request', () => {
    state.request = request({ status: 'IN_MARKETPLACE' });
    renderPage();
    expect(screen.queryByRole('button', { name: en.Requests.repost })).toBeNull();
    expect(screen.queryByText(en.Requests.repostHint)).toBeNull();
  });
});

// Drumul cererii (pasul curent marcat) + propozitia de sus cu singurul ei buton.
describe('request detail journey and next step', () => {
  it('marks the current step and links to the offers when it is the client turn', () => {
    state.request = request({ status: 'OFFERS_RECEIVED' });
    renderPage();
    const steps = within(screen.getByRole('list', { name: 'Request journey' })).getAllByRole('listitem');
    expect(steps).toHaveLength(5);
    expect(steps.map((s) => s.getAttribute('aria-current'))).toEqual([null, null, 'step', null, null]);
    expect(screen.getByRole('link', { name: en.Requests.next.cta.compare }).getAttribute('href')).toBe('/requests/req-1/offers');
    // un singur drum spre oferte pe ecranul de sus
    expect(offerLinks()).toHaveLength(1);
  });

  it('has no offers link while the request waits in the marketplace', () => {
    state.request = request({ status: 'IN_MARKETPLACE' });
    renderPage();
    const steps = within(screen.getByRole('list', { name: 'Request journey' })).getAllByRole('listitem');
    expect(steps[0].getAttribute('aria-current')).toBe('step');
    expect(offerLinks()).toHaveLength(0);
  });

  it('a finished request has every step done and none current', () => {
    state.request = request({ status: 'COMPLETED' });
    renderPage();
    const steps = within(screen.getByRole('list', { name: 'Request journey' })).getAllByRole('listitem');
    expect(steps.some((s) => s.getAttribute('aria-current'))).toBe(false);
    // nu stim inca daca exista o recenzie: nu cerem una, dar comanda se deschide
    expect(screen.getByRole('link', { name: en.Fulfillment.clientSummary.open }).getAttribute('href')).toBe('/requests/req-1/offers');
    expect(screen.queryByRole('link', { name: en.Fulfillment.clientSummary.review })).toBeNull();
  });

  it('a finished request without a review asks for one; with a review it does not', () => {
    state.request = request({ status: 'COMPLETED' });
    state.review = null;
    const v = renderPage();
    expect(screen.getByRole('link', { name: en.Fulfillment.clientSummary.review }).getAttribute('href')).toBe('/requests/req-1/offers');
    v.unmount();
    state.review = { id: 'rv', requestId: 'req-1', rating: 5, comment: null, createdAt: '2026-11-20T10:00:00Z' };
    renderPage();
    expect(screen.queryByRole('link', { name: en.Fulfillment.clientSummary.review })).toBeNull();
    expect(screen.getByRole('link', { name: en.Fulfillment.clientSummary.open })).toBeTruthy();
  });
});

// „Viitoarea mea mobila” (2026-12-28): propozitia de sus se scrie din date, nu doar din status
describe('request detail: where things stand', () => {
  it('counts only the open offers', () => {
    state.request = request({ status: 'OFFERS_RECEIVED' });
    state.quotes = [quote('a'), quote('b'), quote('c', { status: 'EXPIRED' })];
    renderPage();
    expect(within(screen.getByRole('status')).getByText(/2 offers/)).toBeTruthy();
  });

  it('one offer: the button speaks about one offer', () => {
    state.request = request({ status: 'OFFERS_RECEIVED' });
    state.quotes = [quote('a')];
    renderPage();
    expect(screen.getByRole('link', { name: en.Requests.next.cta.viewOffer })).toBeTruthy();
    expect(screen.queryByRole('link', { name: en.Requests.next.cta.compare })).toBeNull();
  });

  it('a pending question comes first, with its own words', () => {
    state.request = request({ status: 'CLAIMED_PARTIAL' });
    state.visibility = visibility({ contactHolders: [holder('s1', 'Firma A', '2026-11-01T08:00:00Z')] });
    state.questions = [{ id: 'q1', claimSlotId: 's1', companyName: 'Firma A', questionText: 'Is the ceiling level?', status: 'PENDING', createdAt: '2026-11-02T08:00:00Z' }];
    renderPage();
    const now = screen.getByRole('status');
    expect(within(now).getByText('Is the ceiling level?')).toBeTruthy();
    expect(within(now).getByText(/Firma A/)).toBeTruthy();
    expect(screen.getByRole('link', { name: en.Requests.next.cta.answer }).getAttribute('href')).toBe('/requests/req-1/offers');
  });

  it('while the facts are on their way, a place is kept instead of a sentence that would change', () => {
    state.request = request({ status: 'OFFERS_RECEIVED' });
    state.quotesLoading = true;
    renderPage();
    expect(screen.getByRole('status').getAttribute('aria-busy')).toBe('true');
    expect(offerLinks()).toHaveLength(0);
  });

  it('asks the server only for what the status needs', () => {
    state.request = request({ status: 'IN_MARKETPLACE' });
    renderPage();
    expect([...new Set([...state.asked.quotes, ...state.asked.questions, ...state.asked.review])]).toEqual(['']);
  });

  it('sent to one company: "sent", never "published", with the way to every company', () => {
    state.request = request({ status: 'IN_MARKETPLACE', publishedAt: '2026-12-20T08:00:00Z', directCompany: { companyId: 'c1', companyName: 'Test Company', slug: 'test' } });
    state.visibility = visibility({ projectVisibleInMarketplace: false, directCompanyName: 'Test Company' });
    renderPage();
    expect(document.body.textContent).toContain('sent on December 20');
    expect(document.body.textContent).not.toMatch(/published/i);
    expect(screen.getByRole('button', { name: en.Requests.direct.release })).toBeTruthy();
  });

  // o firma care se retrage in primele 30 de minute nu a vazut nimic; pagina spune acelasi lucru ca „acasă”
  it.each([
    ['still published', { status: 'IN_MARKETPLACE' }],
    ['expired', {}],
    ['expired, already published again once', { repostUsed: true }],
  ])('%s, the one company left: the main button sends it to every company', (_when, over) => {
    state.request = request({ ...over, directCompany: { companyId: 'c1', companyName: 'Beta Interior', slug: 'b' } });
    state.visibility = visibility({ directCompanyName: 'Beta Interior', projectVisibleInMarketplace: false, companiesLeft: true });
    renderPage();
    expect(screen.getByRole('status').textContent).toContain('Beta Interior is no longer working on your request');
    // un singur buton cu numele acesta pe pagina
    fireEvent.click(screen.getByRole('button', { name: en.Requests.direct.release }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: en.Requests.direct.release }));
    expect(state.sendToAll).toHaveBeenCalledTimes(1);
    // o cerere noua nu e singura cale
    expect(screen.queryByText(en.Requests.repostUsedNote)).toBeNull();
  });

  it('after it was sent to everyone, the keyboard goes on from the sentence about the request', async () => {
    state.request = request({ directCompany: { companyId: 'c1', companyName: 'Beta Interior', slug: 'b' } });
    state.visibility = visibility({ directCompanyName: 'Beta Interior', projectVisibleInMarketplace: false, companiesLeft: true });
    const v = renderPage();
    fireEvent.click(screen.getByRole('button', { name: en.Requests.direct.release }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: en.Requests.direct.release }));
    state.request = request({ status: 'IN_MARKETPLACE' });
    state.visibility = visibility({ companiesLeft: true });
    act(() => state.sendToAll.mock.calls[0][1].onSuccess());
    v.rerender(
      <NextIntlClientProvider locale="en" messages={en}>
        <RequestDetailPage />
      </NextIntlClientProvider>,
    );
    expect(screen.queryByText(/Beta Interior/)).toBeNull();
    // butonul apasat nu mai exista
    await waitFor(() => expect(screen.getByRole('status')).toHaveFocus());
  });

  it('an expired request that companies had taken: the client still sees who had the contact details', () => {
    state.request = request({});
    state.visibility = visibility();
    const v = renderPage();
    expect(screen.queryByText(en.Requests.visibility.title)).toBeNull();
    v.unmount();
    state.visibility = visibility({ companiesLeft: true });
    renderPage();
    expect(screen.getByText(en.Requests.visibility.title)).toBeTruthy();
  });

  it('the picture is an example and says so', () => {
    state.request = request({ status: 'IN_MARKETPLACE', rooms: [{ id: 'r1', roomType: 'KITCHEN', needsDesignHelp: false, answers: null, items: [] }] });
    renderPage();
    expect(screen.getByText(en.Requests.cover.example)).toBeTruthy();
  });
});

describe('request detail: who works for you', () => {
  it('companies in the order of their claims, with what each one is doing and the new messages', () => {
    state.request = request({ status: 'CLAIMED_PARTIAL' });
    state.visibility = visibility({
      contactHolders: [holder('s2', 'Firma B', '2026-11-02T08:00:00Z', { claimStatus: 'OFFER_SENT' }), holder('s1', 'Firma A', '2026-11-01T08:00:00Z')],
    });
    state.threads = [
      { id: 't1', requestId: 'req-1', claimSlotId: 's1', unreadCount: 2 },
      { id: 't9', requestId: 'another', claimSlotId: 's2', unreadCount: 5 },
    ];
    renderPage();
    const list = within(screen.getByRole('region', { name: en.Requests.yourCompanies.title }));
    const rows = list.getAllByRole('listitem').map((li) => li.textContent);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain('Firma A');
    expect(rows[0]).toContain(en.Requests.yourCompanies.preparing);
    expect(rows[1]).toContain('Firma B');
    expect(rows[1]).toContain(en.Requests.yourCompanies.offerSent);
    // mesajele altei cereri nu se amesteca
    expect(list.getAllByRole('link')).toHaveLength(1);
  });

  it('nobody yet: no empty card', () => {
    state.request = request({ status: 'IN_MARKETPLACE' });
    state.visibility = visibility();
    renderPage();
    expect(screen.queryByRole('region', { name: en.Requests.yourCompanies.title })).toBeNull();
  });
});

describe('request detail: the order', () => {
  const order = {
    requestId: 'req-1',
    acceptedAt: '2026-11-03T10:00:00Z',
    deliveredAt: null,
    completedAt: null,
    autoCompleteAt: null,
    company: { name: 'Firma A' },
    contact: { name: 'Persoana de probă', email: 'contact@example.test', phone: '0700 000 001' },
    stages: [
      { stage: 'MEASUREMENTS', done: true, completedAt: '2026-11-05T10:00:00Z' },
      { stage: 'CONTRACT', done: false, completedAt: null },
    ],
  };

  it.each(['ACCEPTED', 'IN_EXECUTION'])('%s: the old question of the chosen company is asked here too', (status) => {
    state.request = request({ status });
    state.fulfillment = { ...order, company: { name: 'Beta Interior' } };
    state.quotes = [quote('b', { status: 'ACCEPTED' })];
    state.questions = [{ id: 'q1', claimSlotId: 'slot-b', companyName: 'Beta Interior', status: 'PENDING', questionText: 'Ceiling height?', answerText: null, createdAt: '2026-12-18T10:00:00Z' }];
    renderPage();
    expect(screen.getByRole('status').textContent).toContain('Beta Interior is waiting for your answer');
    expect(screen.getByRole('link', { name: en.Requests.next.cta.answer }).getAttribute('href')).toBe('/requests/req-1/offers');
  });

  it('delivered: nobody waits for an answer any more', () => {
    state.request = request({ status: 'DELIVERED_BY_COMPANY' });
    state.questions = [{ id: 'q1', claimSlotId: 'slot-b', status: 'PENDING', questionText: 'Ceiling height?', createdAt: '2026-12-18T10:00:00Z' }];
    renderPage();
    expect(state.asked.questions.every((x) => x === '')).toBe(true);
    expect(screen.queryByRole('link', { name: en.Requests.next.cta.answer })).toBeNull();
  });

  // serverul primeste un singur raport deschis
  it.each([
    ['no report', null, true],
    ['a closed report', { id: 'c1', status: 'DISMISSED', openedBy: 'CLIENT', reason: 'WARRANTY_CLAIM', createdAt: '2026-12-01T10:00:00Z' }, true],
    ['an open report', { id: 'c1', status: 'OPEN', openedBy: 'CLIENT', reason: 'WARRANTY_CLAIM', note: null, response: null, responseNote: null, createdAt: '2026-12-01T10:00:00Z' }, false],
    ['a report that could not be read', undefined, false],
  ])('finished, with %s: the warranty promise appears = %s', (_name, report, shown) => {
    state.request = request({ status: 'COMPLETED' });
    state.fulfillment = { ...order, completedAt: '2026-11-20T10:00:00Z' };
    state.warranty = { completedAt: '2026-11-20T10:00:00Z', months: 24, endsAt: '2028-11-20T10:00:00Z', open: true };
    state.report = report;
    renderPage();
    // inceputul propozitiei, pana la prima cifra scrisa din date
    const promise = en.Fulfillment.warranty.intro.split('{')[0];
    expect(promise.length).toBeGreaterThan(10);
    expect(document.body.textContent!.includes(promise)).toBe(shown);
  });

  // the server keeps the chosen company's claim on OFFER_SENT until the order is completed
  it('once an offer is accepted, nothing talks about accepting another one', () => {
    state.request = request({ status: 'IN_EXECUTION', directCompany: { companyId: 'c1', companyName: 'Alfa', slug: 'alfa' } });
    state.visibility = visibility({ projectVisibleInMarketplace: false, directCompanyName: 'Alfa', contactHolders: [holder('s1', 'Alfa', '2026-12-01T08:00:00Z', { claimStatus: 'OFFER_SENT' })] });
    renderPage();
    expect(screen.getByText(en.Requests.visibility.title)).toBeTruthy();
    expect(screen.queryByText(en.Requests.visibility.note)).toBeNull();
    expect(screen.queryByText(en.Requests.visibility.noteDirect)).toBeNull();
  });

  it('shows the stages, the person to talk to and, for an accepted 3D offer, the furniture itself', () => {
    state.request = request({ status: 'IN_EXECUTION' });
    state.fulfillment = order;
    state.quotes = [quote('a', { status: 'ACCEPTED', versions: [{ id: 'v1', version: 1, has3d: true, deliveryDate: null }] })];
    renderPage();
    const card = within(screen.getByRole('region', { name: en.Fulfillment.clientProject.stagesTitle }));
    expect(card.getAllByRole('listitem')).toHaveLength(2);
    expect(card.getByRole('link', { name: /0700 000 001/ }).getAttribute('href')).toBe('tel:0700000001');
    expect(card.getByRole('link', { name: /contact@example\.test/ }).getAttribute('href')).toBe('mailto:contact@example.test');
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: en.Fulfillment.clientSummary.open3d }));
    // fereastra poarta numele butonului ("mobila ta"), nu "oferta, varianta 1"
    expect(screen.getByRole('dialog', { name: en.Fulfillment.clientSummary.title3d })).toBeTruthy();
  });

  it('without a 3D model there is no 3D button', () => {
    state.request = request({ status: 'IN_EXECUTION' });
    state.fulfillment = order;
    state.quotes = [quote('a', { status: 'ACCEPTED' })];
    renderPage();
    expect(screen.queryByRole('button', { name: en.Fulfillment.clientSummary.open3d })).toBeNull();
    expect(screen.getByRole('link', { name: en.Fulfillment.clientSummary.open })).toBeTruthy();
  });
});

// editarea dupa preluare: avertismentul vine in dialogul aplicatiei, nu in fereastra browserului
describe('request detail: editing', () => {
  it('before any claim the form opens at once', () => {
    state.request = request({ status: 'IN_MARKETPLACE' });
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: /Edit request/ }));
    expect(state.push).toHaveBeenCalledWith('/requests/req-1/edit');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('after a claim the warning comes first', () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    state.request = request({ status: 'CLAIMED_PARTIAL' });
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: /Edit request/ }));
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(state.push).not.toHaveBeenCalled();
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByText(en.Requests.editPostClaimWarning)).toBeTruthy();
    fireEvent.click(dialog.getByRole('button', { name: en.Requests.drafts.continue }));
    expect(state.push).toHaveBeenCalledWith('/requests/req-1/edit');
    confirmSpy.mockRestore();
  });
});

// b3: mesajul de reusita apare PE pagina cererii, o singura data
describe('request detail success message after publishing', () => {
  beforeEach(() => {
    sessionStorage.clear();
    state.toastSuccess.mockClear();
    state.request = request({ status: 'IN_MARKETPLACE' });
  });
  const renderStrict = () => render(
    <StrictMode>
      <NextIntlClientProvider locale="en" messages={en}>
        <RequestDetailPage />
      </NextIntlClientProvider>
    </StrictMode>,
  );

  it('shows "published" once, then never again (reload, back)', () => {
    leavePublishNotice('req-1', 'published');
    const view = renderStrict();
    expect(state.toastSuccess).toHaveBeenCalledTimes(1);
    expect(state.toastSuccess).toHaveBeenCalledWith(en.Configurator.review.publishedToast);
    expect(sessionStorage.getItem(PUBLISH_NOTICE_KEY)).toBeNull();
    view.unmount();
    renderStrict();
    expect(state.toastSuccess).toHaveBeenCalledTimes(1);
  });

  it('shows "changes saved" after an edit', () => {
    leavePublishNotice('req-1', 'editSaved');
    renderPage();
    expect(state.toastSuccess).toHaveBeenCalledWith(en.Configurator.review.editSavedToast);
  });

  it('without a notice, or with a notice for another request, shows nothing', () => {
    renderPage();
    leavePublishNotice('req-2', 'published');
    renderPage();
    expect(state.toastSuccess).not.toHaveBeenCalled();
  });

  it('an expired notice shows nothing and is cleaned up', () => {
    sessionStorage.setItem(PUBLISH_NOTICE_KEY, JSON.stringify({ requestId: 'req-1', kind: 'published', at: Date.now() - PUBLISH_NOTICE_TTL_MS - 1 }));
    renderPage();
    expect(state.toastSuccess).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(PUBLISH_NOTICE_KEY)).toBeNull();
  });
});

// b11: aceeasi suma ca in Sumar, in lei, fara trepte
describe('request detail budget (b11)', () => {
  it('shows the chosen amount in lei, not a budget band', () => {
    state.request = request({ status: 'IN_MARKETPLACE', budgetRange: 'FROM_5K_TO_15K', budgetEstimateRon: 12000, budgetDeclared: true });
    renderPage();
    expect(screen.getByText('12,000 lei')).toBeTruthy();
    expect(screen.queryByText(en.Requests.budget.FROM_5K_TO_15K)).toBeNull();
  });

  // M2: clientul isi vede suma salvata si la o cerere veche (sunt datele lui), sub eticheta neutra
  it('an old request (amount not declared) still shows the client their saved amount under "Budget"', () => {
    state.request = request({ status: 'IN_MARKETPLACE', budgetRange: 'OVER_15K', budgetEstimateRon: 24000, budgetDeclared: false });
    renderPage();
    expect(screen.getByText('24,000 lei')).toBeTruthy();
    expect(screen.getByText(en.Requests.field.budgetRange)).toBeTruthy();
    expect(screen.queryByText(en.Requests.budgetView.declaredLabel)).toBeNull();
  });

  it('"I prefer not to share" and old requests without an amount show "Budget not stated"', () => {
    state.request = request({ status: 'IN_MARKETPLACE', budgetRange: 'UNDER_5K', budgetEstimateRon: null });
    renderPage();
    expect(screen.getByText(en.Requests.budgetView.undisclosed)).toBeTruthy();
    expect(screen.queryByText(en.Requests.budget.UNDER_5K)).toBeNull();
  });
});

// d5: fisa cererii reia randurile din Sumar — inclusiv contactele transmise firmelor si un
// singur rand "Cum ai pornit cererea"
describe('request detail sheet repeats the summary rows (d5)', () => {
  it('shows budget, deadline, address, the contacts sent to companies and the start mode', () => {
    state.request = request({
      status: 'IN_MARKETPLACE',
      budgetRange: 'FROM_5K_TO_15K', budgetEstimateRon: 12000, budgetDeclared: true,
      deadlineBucket: 'ONE_TO_THREE_MONTHS',
      contactPreferences: [
        { id: 'c1', channel: 'EMAIL', value: 'ana@example.test' },
        { id: 'c2', channel: 'PHONE', value: '+40 722 000 000' },
      ],
      rooms: [
        { id: 'r1', roomType: 'KITCHEN', needsDesignHelp: false, answers: { a: 1 }, items: [] },
        { id: 'r2', roomType: 'BATHROOM', needsDesignHelp: true, answers: null, items: [] },
      ],
    });
    renderPage();
    expect(screen.getByText(en.Requests.field.budgetRange)).toBeTruthy();
    expect(screen.getByText(en.Requests.field.addressText)).toBeTruthy();
    expect(screen.getByText(en.Configurator.review.facts.contact)).toBeTruthy();
    expect(screen.getByText(/ana@example\.test/)).toBeTruthy();
    expect(screen.getByText(/\+40 722 000 000/)).toBeTruthy();
    // un singur rand despre mod, cu camerele care au nevoie de ajutor
    expect(screen.getAllByText(en.Configurator.review.facts.mode)).toHaveLength(1);
    expect(screen.getByText(en.Configurator.start.STANDARD.title)).toBeTruthy();
    expect(screen.getByText(new RegExp(en.Configurator.rooms.type.BATHROOM))).toBeTruthy();
    expect(screen.queryByText(en.Requests.field.hasOwnProject)).toBeNull();
  });

  it('own project → "I already have a project"', () => {
    state.request = request({ status: 'IN_MARKETPLACE', hasOwnProject: true });
    renderPage();
    expect(screen.getByText(en.Configurator.start.OWN_PROJECT.title)).toBeTruthy();
  });
});

// d4 (verificarea etapei 7): imaginea 3D a piesei se arata o singura data — in cardul piesei,
// nu si in lista "Atasamente"
describe('request detail attachments', () => {
  const file = (id: string) => ({ id, fileName: `${id}.png`, mimeType: 'image/png', sizeBytes: 10, scanStatus: 'CLEAN', downloadUrl: `https://files.test/${id}.png` });
  const wardrobe = { id: 'r1', roomType: 'PIECE_WARDROBE', flowVersion: 4, needsDesignHelp: false, lengthM: 1, widthM: 0.6, heightM: 2.2, items: [], answers: { config3d: defaultPieceConfig('WARDROBE'), snapshot3d: ['snap'], sketch: ['sketch'] } };

  it('lists the sketch but not the 3D image already shown in the piece card', () => {
    state.request = request({ status: 'IN_MARKETPLACE', rooms: [wardrobe], attachments: [file('snap'), file('sketch')] });
    const { container } = renderPage();
    const section = container.querySelector('[aria-labelledby="request-attachments-title"]') as HTMLElement;
    expect(section.querySelector('[data-attachment-thumb="sketch"]')).not.toBeNull();
    expect(section.querySelector('[data-attachment-thumb="snap"]')).toBeNull();
  });

  it('hides the section when the 3D image is the only file', () => {
    state.request = request({ status: 'IN_MARKETPLACE', rooms: [wardrobe], attachments: [file('snap')] });
    const { container } = renderPage();
    expect(container.querySelector('[aria-labelledby="request-attachments-title"]')).toBeNull();
  });

  it('keeps the image in the list when the card cannot show it (design-help room)', () => {
    state.request = request({ status: 'IN_MARKETPLACE', rooms: [{ ...wardrobe, needsDesignHelp: true }], attachments: [file('snap')] });
    const { container } = renderPage();
    expect(container.querySelector('[data-attachment-thumb="snap"]')).not.toBeNull();
  });
});

// e4: stergerea cu dialogul aplicatiei (nu fereastra browserului), consecintele spuse, apoi
// mesajul de reusita pe lista de cereri
describe('request detail delete dialog (e4)', () => {
  it('explains the consequences and deletes only after "Delete permanently"', () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    state.request = request({ status: 'OFFERS_RECEIVED' });
    state.toastSuccess.mockClear();
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: `${en.Requests.deleteRequest}…` }));
    expect(confirmSpy).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(en.Requests.deleteDialog.title)).toBeTruthy();
    expect(within(dialog).getByText(en.Requests.deleteDialog.permanent)).toBeTruthy();
    expect(within(dialog).getByText(en.Requests.deleteDialog.offers)).toBeTruthy();
    expect(within(dialog).getByText(en.Requests.deleteDialog.chats)).toBeTruthy();
    expect(within(dialog).getByText(en.Requests.deleteDialog.credits)).toBeTruthy();
    expect(state.del.mutate).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: en.Requests.deleteDialog.confirm }));
    expect(state.del.mutate).toHaveBeenCalledTimes(1);
    const [id, opts] = (state.del.mutate as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(id).toBe('req-1');
    opts.onSuccess();
    expect(state.toastSuccess).toHaveBeenCalledWith(en.Requests.deleteDialog.done);
    expect(state.replace).toHaveBeenCalledWith('/requests');
    confirmSpy.mockRestore();
  });

  it('cancel closes the dialog without deleting', () => {
    state.request = request({ status: 'IN_MARKETPLACE' });
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: `${en.Requests.deleteRequest}…` }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: en.Requests.deleteDialog.cancel }));
    expect(state.del.mutate).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a server error stays in the dialog', () => {
    state.request = request({ status: 'IN_MARKETPLACE' });
    state.del = { ...state.del, error: new ApiError('REQUEST_NOT_DELETABLE', 400, 'nope') };
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: `${en.Requests.deleteRequest}…` }));
    expect(within(screen.getByRole('dialog')).getByRole('alert')).toBeTruthy();
  });
});

// f6-2 / f6 (etapa 9): „Republica cu modificari” pe cererea expirata; textul despre preluari
// dispare unde nu exista preluari active
describe('request detail — repost with changes (f6)', () => {
  beforeEach(() => {
    sessionStorage.clear();
    state.toastSuccess.mockClear();
    state.repost = { mutate: vi.fn(), isPending: false, isSuccess: false, error: null };
  });

  it('an expired request with the repost unused links to the prefilled form', () => {
    state.request = request({});
    renderPage();
    expect(screen.getByRole('link', { name: en.Requests.repostWithChanges }).getAttribute('href')).toBe('/requests/req-1/edit');
    // republicarea identica ramane
    expect(screen.getByRole('button', { name: en.Requests.repost })).toBeTruthy();
  });

  it('no repost-with-changes link once the repost was used, nor on a live request', () => {
    state.request = request({ repostUsed: true });
    const v = renderPage();
    expect(screen.queryByRole('link', { name: en.Requests.repostWithChanges })).toBeNull();
    v.unmount();
    state.request = request({ status: 'IN_MARKETPLACE' });
    renderPage();
    expect(screen.queryByRole('link', { name: en.Requests.repostWithChanges })).toBeNull();
  });

  it('the delete card talks about active claims only when a company has claimed the request', () => {
    state.request = request({});
    let v = renderPage();
    expect(screen.queryByText(en.Requests.deleteSection.hint)).toBeNull();
    expect(screen.getByText(en.Requests.deleteSection.hintNoClaims)).toBeTruthy();
    v.unmount();
    state.request = request({ status: 'IN_MARKETPLACE' });
    v = renderPage();
    expect(screen.queryByText(en.Requests.deleteSection.hint)).toBeNull();
    expect(screen.getByText(en.Requests.deleteSection.hintNoClaims)).toBeTruthy();
    v.unmount();
    state.request = request({ status: 'CLAIMED_PARTIAL' });
    renderPage();
    expect(screen.getByText(en.Requests.deleteSection.hint)).toBeTruthy();
  });

  it('after saving the repost with changes the page shows its own message', () => {
    state.request = request({ status: 'IN_MARKETPLACE', repostUsed: true });
    leavePublishNotice('req-1', 'reposted');
    renderPage();
    expect(state.toastSuccess).toHaveBeenCalledWith(en.Configurator.review.repostedToast);
  });
});
