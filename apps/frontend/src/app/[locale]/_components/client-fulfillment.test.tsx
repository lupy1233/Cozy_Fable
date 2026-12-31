import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ro from '../../../messages/ro.json';
import en from '../../../messages/en.json';
import { ClientFulfillment } from './client-fulfillment';

// e2 (plan reparatii 2026-11-13): recenzia pleaca doar cu stele alese si dupa rezumat;
// "Confirma livrarea" cere dialog cu varianta "Am o problema"; dupa finalizare clientul
// poate raporta o problema in fereastra de garantie.

const confirmMutate = vi.fn();
const reviewMutate = vi.fn();
const caseMutate = vi.fn();
const warrantyMutate = vi.fn();
const respondMutate = vi.fn();
const mutation = (mutate: ReturnType<typeof vi.fn>) => ({ mutate, reset: vi.fn(), isPending: false, error: null });
let projectCase: unknown = null;
let warranty: unknown = null;
let fulfillment: unknown = null;
let review: unknown = null;
// o citire care n-a reusit: `data` lipseste (null inseamna ca serverul a raspuns „nu exista”)
const refetch = { order: vi.fn(), report: vi.fn(), review: vi.fn(), warranty: vi.fn() };
const failed = new Set<keyof typeof refetch>();
const read = (name: keyof typeof refetch, data: unknown) => {
  const isError = failed.has(name);
  return { data: isError ? undefined : data, isPending: false, isError, refetch: refetch[name] };
};

vi.mock('@/hooks/use-fulfillment', () => ({
  useClientFulfillment: () => read('order', fulfillment),
  useConfirmDelivery: () => mutation(confirmMutate),
  useCreateReview: () => mutation(reviewMutate),
  useOpenProjectCase: () => mutation(caseMutate),
  useOpenWarrantyCase: () => mutation(warrantyMutate),
  useRespondProjectCase: () => mutation(respondMutate),
  useProjectCase: () => read('report', projectCase),
  useReview: () => read('review', review),
  useWarrantyWindow: () => read('warranty', warranty),
}));

const page = (status: string) => (
  <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
    <ClientFulfillment requestId="r1" status={status} />
  </NextIntlClientProvider>
);
function renderIt(status: string) {
  return render(page(status));
}

beforeEach(() => {
  vi.clearAllMocks();
  failed.clear();
  projectCase = null;
  warranty = null;
  fulfillment = null;
  review = null;
});

// e1-1 / e1-2: contactul persoanei responsabile, datele firmei si etapele — doar ce trimite serverul
describe('ClientFulfillment — dupa acceptare (e1)', () => {
  const stages = [
    { stage: 'MEASUREMENTS', done: true, completedAt: '2026-11-10T10:00:00Z', completedByName: 'Ion Pop' },
    { stage: 'CONTRACT', done: false, completedAt: null, completedByName: null },
    { stage: 'PRODUCTION', done: false, completedAt: null, completedByName: null },
    { stage: 'INSTALLATION', done: false, completedAt: null, completedByName: null },
  ];
  const full = {
    requestId: 'r1',
    acceptedAt: '2026-11-01T10:00:00Z',
    deliveredAt: null,
    completedAt: null,
    autoCompleteAt: null,
    company: { name: 'Mobila Bună SRL', cui: 'RO123456', addressText: 'Str. Lemnului 3', city: 'Cluj-Napoca', county: 'Cluj' },
    contact: { name: 'Ion Pop', email: 'ion@firma.ro', phone: '+40722000111' },
    stages,
  };

  it('arata persoana responsabila (mailto / tel), firma (CUI, adresa) si etapele cu data', () => {
    fulfillment = full;
    renderIt('ACCEPTED');
    expect(screen.getByText('Ion Pop')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'ion@firma.ro' }).getAttribute('href')).toBe('mailto:ion@firma.ro');
    expect(screen.getByRole('link', { name: '+40722000111' }).getAttribute('href')).toBe('tel:+40722000111');
    expect(screen.getByText('Mobila Bună SRL')).toBeTruthy();
    expect(screen.getByText('CUI RO123456')).toBeTruthy();
    expect(screen.getByText('Str. Lemnului 3, Cluj-Napoca, Cluj')).toBeTruthy();
    expect(screen.getByText('Măsurători')).toBeTruthy();
    expect(screen.getByText('Bifată pe 10 noiembrie 2026')).toBeTruthy();
    expect(screen.getAllByText('Încă nebifată')).toHaveLength(3);
    // clientul doar vede etapele
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('fara telefon: nu apare legatura tel:', () => {
    fulfillment = { ...full, contact: { ...full.contact, phone: null } };
    renderIt('IN_EXECUTION');
    expect(screen.queryByRole('link', { name: /^\+40/ })).toBeNull();
    expect(screen.getByRole('link', { name: 'ion@firma.ro' })).toBeTruthy();
  });

  it('fara oferta acceptata (company / contact null, stages []) → nimic din ele', () => {
    fulfillment = { ...full, acceptedAt: null, company: null, contact: null, stages: [] };
    renderIt('ACCEPTED');
    expect(screen.queryByText('Cu cine vorbești')).toBeNull();
    expect(screen.queryByText('Cum avansează comanda')).toBeNull();
    expect(screen.queryByRole('link', { name: /@/ })).toBeNull();
  });

  it.each(['IN_MARKETPLACE', 'OFFERS_RECEIVED', 'NEGOTIATION', 'EXPIRED'])('%s: inainte de o oferta acceptata nu exista comanda, deci nimic', (status) => {
    fulfillment = full;
    expect(renderIt(status).container).toBeEmptyDOMElement();
  });

  // m2 (revizie e5): dupa finalizare contactul ramane (garantie) — aratam ce trimite serverul
  it.each(['COMPLETED', 'DISPUTED'])('%s: contactul si firma trimise de server raman vizibile', (status) => {
    fulfillment = { ...full, completedAt: '2026-11-20T10:00:00Z' };
    renderIt(status);
    expect(screen.getByText('Cu cine vorbești')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'ion@firma.ro' }).getAttribute('href')).toBe('mailto:ion@firma.ro');
    expect(screen.getByText('CUI RO123456')).toBeTruthy();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('COMPLETED fara date de la server → fara card de contact', () => {
    fulfillment = { ...full, company: null, contact: null, stages: [] };
    renderIt('COMPLETED');
    expect(screen.queryByText('Cu cine vorbești')).toBeNull();
  });

  it('livrata: data finalizarii automate + contactul raman vizibile', () => {
    fulfillment = { ...full, deliveredAt: '2026-11-12T10:00:00Z', autoCompleteAt: '2026-11-26T10:00:00Z' };
    renderIt('DELIVERED_BY_COMPANY');
    expect(screen.getByText(/se finalizează automat pe 26 noiembrie 2026/)).toBeTruthy();
    expect(screen.getByText('Cu cine vorbești')).toBeTruthy();
  });
});

describe('ClientFulfillment — recenzia (e2 pasul 1)', () => {
  it('nota porneste goala: butonul e inactiv fara stele, apoi cere rezumatul inainte de trimitere', async () => {
    renderIt('COMPLETED');
    const send = screen.getByRole('button', { name: 'Trimite recenzia' });
    expect(send).toBeDisabled();
    expect(screen.queryAllByRole('button', { pressed: true })).toHaveLength(0);

    await userEvent.click(screen.getByRole('button', { name: 'Acordă 4 din 5 stele' }));
    expect(send).toBeEnabled();
    await userEvent.click(send);
    expect(reviewMutate).not.toHaveBeenCalled();
    expect(screen.getByText('Trimiți nota 4 din 5. Nu se mai poate schimba.')).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'Da, trimite recenzia' }));
    expect(reviewMutate).toHaveBeenCalledWith({ rating: 4, comment: undefined });
  });

  it('sub 3 stele rezumatul arata si avertismentul de disputa', async () => {
    renderIt('COMPLETED');
    await userEvent.click(screen.getByRole('button', { name: 'Acordă 2 din 5 stele' }));
    await userEvent.click(screen.getByRole('button', { name: 'Trimite recenzia' }));
    expect(screen.getByText('Trimiți nota 2 din 5. Nu se mai poate schimba.')).toBeTruthy();
    expect(screen.getByText(/deschide automat o dispută/)).toBeTruthy();
    // cititorul de ecran le spune pe amandoua, inainte de butonul care trimite
    expect(document.activeElement).toHaveTextContent(/Nu se mai poate schimba\..*deschide automat o dispută/);
  });

  it('de la tastatura: butonul apasat dispare, deci focusul trece pe rezumat, iar „Înapoi” il intoarce', async () => {
    renderIt('COMPLETED');
    await userEvent.click(screen.getByRole('button', { name: 'Acordă 4 din 5 stele' }));
    screen.getByRole('button', { name: 'Trimite recenzia' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(document.activeElement).toHaveTextContent('Trimiți nota 4 din 5. Nu se mai poate schimba.');
    // pe rezumat, nu pe butonul final: un Enter tinut apasat ar trimite recenzia
    await userEvent.keyboard('{Enter}');
    expect(reviewMutate).not.toHaveBeenCalled();
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'Da, trimite recenzia' })).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'Înapoi' })).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: 'Trimite recenzia' })).toHaveFocus();
  });

  it('alta nota, cu rezumatul deschis: focusul ramane pe steaua apasata', async () => {
    renderIt('COMPLETED');
    await userEvent.click(screen.getByRole('button', { name: 'Acordă 4 din 5 stele' }));
    await userEvent.click(screen.getByRole('button', { name: 'Trimite recenzia' }));
    await userEvent.click(screen.getByRole('button', { name: 'Acordă 5 din 5 stele' }));
    expect(screen.queryByText(/Nu se mai poate schimba/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Acordă 5 din 5 stele' })).toHaveFocus();
  });

  it('dupa trimitere, recenzia ia locul formularului cu tot cu buton: focusul trece pe titlul ei', async () => {
    const { rerender, unmount } = renderIt('COMPLETED');
    await userEvent.click(screen.getByRole('button', { name: 'Acordă 4 din 5 stele' }));
    await userEvent.click(screen.getByRole('button', { name: 'Trimite recenzia' }));
    await userEvent.click(screen.getByRole('button', { name: 'Da, trimite recenzia' }));
    review = { rating: 4, comment: null };
    rerender(page('COMPLETED'));
    expect(screen.getByRole('heading', { name: 'Recenzia ta' })).toHaveFocus();
    unmount();
    // la o vizita obisnuita, focusul nu se muta singur
    renderIt('COMPLETED');
    expect(screen.getByRole('heading', { name: 'Recenzia ta' })).not.toHaveFocus();
  });
});

// Regula acestor pagini: ce nu s-a incarcat nu se afirma, si se poate cere din nou.
describe('ClientFulfillment — o citire care nu a reusit', () => {
  const openWarranty = { completedAt: '2026-11-01T10:00:00Z', months: 24, endsAt: '2028-11-01T10:00:00Z', open: true };
  const retry = () => userEvent.click(screen.getByRole('button', { name: 'Reîncearcă' }));

  it('recenzia: clientul care a lasat deja una nu e intrebat inca o data', async () => {
    failed.add('review');
    renderIt('COMPLETED');
    expect(screen.queryByRole('group', { name: ro.Fulfillment.reviewPickStars })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Trimite recenzia' })).toBeNull();
    expect(screen.getByRole('alert')).toBeInTheDocument();
    await retry();
    expect(refetch.review).toHaveBeenCalledTimes(1);
    // doar ce a esuat se cere din nou
    expect(refetch.order).not.toHaveBeenCalled();
    expect(refetch.report).not.toHaveBeenCalled();
    expect(refetch.warranty).not.toHaveBeenCalled();
  });

  it('raportul, cat se lucreaza: nu ofera „Comanda s-a blocat?” ca si cum n-ar fi niciunul', async () => {
    failed.add('report');
    renderIt('ACCEPTED');
    expect(screen.queryByRole('button', { name: 'Comanda s-a blocat?' })).toBeNull();
    expect(screen.getByRole('alert')).toBeInTheDocument();
    await retry();
    expect(refetch.report).toHaveBeenCalledTimes(1);
    expect(refetch.review).not.toHaveBeenCalled();
  });

  it('raportul, dupa finalizare: nici raportul in garantie nu se ofera pe nestiute', () => {
    failed.add('report');
    warranty = openWarranty;
    renderIt('COMPLETED');
    expect(screen.queryByRole('button', { name: 'Raportează o problemă' })).toBeNull();
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('raportul, dupa finalizare si recenzie: cat lipseste butonul, nici capul paginii nu trimite la el', () => {
    const now = ro.Fulfillment.order.now.COMPLETED;
    warranty = openWarranty;
    review = { rating: 5, comment: null };
    failed.add('report');
    const { rerender } = renderIt('COMPLETED');
    expect(screen.getByText(now.title)).toBeInTheDocument();
    expect(screen.queryByText(new RegExp(now.body))).toBeNull();
    // citit intre timp: nu exista niciunul, deci apar impreuna
    failed.clear();
    rerender(page('COMPLETED'));
    expect(screen.getByText(new RegExp(now.body))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Raportează o problemă' })).toBeInTheDocument();
  });

  it('raportul, la livrare: „Am o problemă” ramane langa confirmare (serverul spune daca exista deja unul), dar nu promitem unul si mai tarziu', async () => {
    failed.add('report');
    renderIt('DELIVERED_BY_COMPANY');
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Am o problemă' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Confirmă livrarea' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Am o problemă' })).toBeInTheDocument();
    expect(within(dialog).queryByText(ro.Fulfillment.order.confirmLater)).toBeNull();
  });

  it('perioada de garantie: blocul nu dispare in tacere', async () => {
    failed.add('warranty');
    renderIt('COMPLETED');
    expect(screen.getByRole('alert')).toBeInTheDocument();
    await retry();
    expect(refetch.warranty).toHaveBeenCalledTimes(1);
  });

  it('recenzia dupa o disputa: se spune ca nu s-a incarcat', () => {
    failed.add('review');
    renderIt('DISPUTED');
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('mai multe deodata: un singur mesaj, o singura apasare', async () => {
    failed.add('order').add('report');
    renderIt('IN_EXECUTION');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    await retry();
    expect(refetch.order).toHaveBeenCalledTimes(1);
    expect(refetch.report).toHaveBeenCalledTimes(1);
  });

  it('ce nu conteaza inca nu face galagie: recenzia, inainte de finalizare', () => {
    failed.add('review');
    renderIt('ACCEPTED');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: 'Comanda s-a blocat?' })).toBeInTheDocument();
  });
});

describe('ClientFulfillment — confirmarea livrarii (e2 pasii 2-3)', () => {
  it('"Confirmă livrarea" deschide un dialog; confirmarea pleaca doar din dialog', async () => {
    renderIt('DELIVERED_BY_COMPANY');
    await userEvent.click(screen.getByRole('button', { name: 'Confirmă livrarea' }));
    expect(confirmMutate).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Am o problemă' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Am verificat, confirm livrarea' }));
    expect(confirmMutate).toHaveBeenCalledWith('r1', expect.anything());
  });

  it('"Am o problemă" trimite raportul de proiect (motiv OTHER + nota), fara confirmare', async () => {
    renderIt('DELIVERED_BY_COMPANY');
    await userEvent.click(screen.getByRole('button', { name: 'Confirmă livrarea' }));
    await userEvent.click(screen.getByRole('button', { name: 'Am o problemă' }));
    const submit = screen.getByRole('button', { name: 'Trimite raportul' });
    expect(submit).toBeDisabled();
    await userEvent.type(screen.getByRole('textbox'), 'Lipsește un raft');
    await userEvent.click(submit);
    expect(caseMutate).toHaveBeenCalledWith({ reason: 'OTHER', note: 'Lipsește un raft' }, expect.anything());
    expect(confirmMutate).not.toHaveBeenCalled();
  });

  it('cu raport deschis: mesajul despre finalizarea automata oprita', () => {
    projectCase = { status: 'OPEN', reason: 'OTHER', openedBy: 'CLIENT', createdAt: '2026-11-10T10:00:00Z' };
    renderIt('DELIVERED_BY_COMPANY');
    expect(screen.getByText(/comanda nu se finalizează automat/)).toBeTruthy();
  });
});

// Serverul raspunde, fereastra se inchide, apoi vine raportul: butonul apasat dispare cu tot cu formularul lui.
describe('ClientFulfillment — dupa un raport trimis, de la tastatura', () => {
  const now = '2026-12-20T10:00:00Z';
  const mine = { id: 'c1', status: 'OPEN', openedBy: 'CLIENT', reason: 'OTHER', note: 'Ușă zgâriată', response: null, responseNote: null, respondedAt: null, resolvedAt: null, createdAt: now };
  const theirs = { ...mine, id: 'c2', openedBy: 'COMPANY', reason: 'CLIENT_UNRESPONSIVE', note: null };
  const sent = (mutate: typeof caseMutate) => act(() => mutate.mock.calls.at(-1)![1].onSuccess());
  const press = (name: string) => userEvent.click(screen.getByRole('button', { name }));
  const windowClosed = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

  it('„Am o problemă”: focusul trece pe titlul raportului, nu la inceputul paginii', async () => {
    const { rerender } = renderIt('DELIVERED_BY_COMPANY');
    await press('Am o problemă');
    await userEvent.type(within(screen.getByRole('dialog')).getByRole('textbox'), 'Ușă zgâriată');
    await press('Trimite raportul');
    sent(caseMutate);
    await windowClosed();
    projectCase = mine;
    rerender(page('DELIVERED_BY_COMPANY'));
    expect(screen.getByRole('heading', { name: 'Raportul tău' })).toHaveFocus();
  });

  it('raspunsul la raportul firmei: la fel', async () => {
    projectCase = theirs;
    const { rerender } = renderIt('IN_EXECUTION');
    await press(ro.Fulfillment.order.case.keep);
    projectCase = { ...theirs, response: 'CONTESTED', respondedAt: now };
    rerender(page('IN_EXECUTION'));
    expect(respondMutate).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('heading', { name: 'Raportul firmei' })).toHaveFocus();
  });

  it('„Comanda s-a blocat?”: la fel', async () => {
    const { rerender } = renderIt('IN_EXECUTION');
    await press(ro.Fulfillment.projectCase.reportTitle);
    await userEvent.click(screen.getAllByRole('radio')[0]);
    await press(ro.Fulfillment.projectCase.submit);
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: ro.Fulfillment.projectCase.submit }));
    sent(caseMutate);
    await windowClosed();
    projectCase = { ...mine, reason: 'FIRM_UNRESPONSIVE' };
    rerender(page('IN_EXECUTION'));
    expect(screen.getByRole('heading', { name: 'Raportul tău' })).toHaveFocus();
  });

  it.each(['raportul vine dupa ce s-a inchis fereastra', 'raportul vine odata cu raspunsul'])('in garantie, %s: la fel', async (when) => {
    warranty = { completedAt: '2026-11-01T10:00:00Z', months: 24, endsAt: '2028-11-01T10:00:00Z', open: true };
    const { rerender } = renderIt('COMPLETED');
    await press('Raportează o problemă');
    await userEvent.type(screen.getByRole('textbox', { name: /Descrie problema/ }), 'Ușa s-a lăsat');
    await press('Trimite raportul');
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Trimite raportul' }));
    const arrives = () => {
      projectCase = { ...mine, reason: 'WARRANTY_CLAIM' };
      rerender(page('COMPLETED'));
    };
    if (when.endsWith('raspunsul')) arrives();
    sent(warrantyMutate);
    await windowClosed();
    if (!when.endsWith('raspunsul')) arrives();
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Raportul tău' })).toHaveFocus());
  });

  it('un raport venit singur, de la firma, nu muta focusul nimanui', async () => {
    const { rerender } = renderIt('IN_EXECUTION');
    projectCase = theirs;
    rerender(page('IN_EXECUTION'));
    expect(screen.getByRole('heading', { name: 'Vrei să continui comanda?' })).toBeInTheDocument();
    expect(document.body).toHaveFocus();
  });
});

describe('ClientFulfillment — raportare in garantie (e2-2)', () => {
  it('in fereastra: "Raportează o problemă" → nota → confirmare → trimitere', async () => {
    warranty = { completedAt: '2026-11-01T10:00:00Z', months: 24, endsAt: '2028-11-01T10:00:00Z', open: true };
    renderIt('COMPLETED');
    await userEvent.click(screen.getByRole('button', { name: 'Raportează o problemă' }));
    await userEvent.type(screen.getByRole('textbox', { name: /Descrie problema/ }), 'Ușa s-a lăsat');
    await userEvent.click(screen.getByRole('button', { name: 'Trimite raportul' }));
    expect(warrantyMutate).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Trimite raportul' }));
    expect(warrantyMutate).toHaveBeenCalledWith({ note: 'Ușa s-a lăsat' }, expect.anything());
  });

  it('de la tastatura: se scrie direct in campul deschis, iar „Renunță” duce inapoi la buton', async () => {
    warranty = { completedAt: '2026-11-01T10:00:00Z', months: 24, endsAt: '2028-11-01T10:00:00Z', open: true };
    renderIt('COMPLETED');
    // o vizita obisnuita nu muta focusul nimanui
    expect(document.body).toHaveFocus();
    await userEvent.click(screen.getByRole('button', { name: 'Raportează o problemă' }));
    expect(screen.getByRole('textbox', { name: /Descrie problema/ })).toHaveFocus();
    await userEvent.click(screen.getByRole('button', { name: ro.Fulfillment.warranty.cancel }));
    expect(screen.getByRole('button', { name: 'Raportează o problemă' })).toHaveFocus();
  });

  it('dupa fereastra: fara buton, cu data de sfarsit', () => {
    warranty = { completedAt: '2024-01-01T10:00:00Z', months: 24, endsAt: '2026-01-01T10:00:00Z', open: false };
    renderIt('COMPLETED');
    expect(screen.queryByRole('button', { name: 'Raportează o problemă' })).toBeNull();
    expect(screen.getByText(/s-a încheiat pe/)).toBeTruthy();
  });

  it('raport in garantie deschis: confirmarea primirii', () => {
    warranty = { completedAt: '2026-11-01T10:00:00Z', months: 24, endsAt: '2028-11-01T10:00:00Z', open: true };
    projectCase = { status: 'OPEN', reason: 'WARRANTY_CLAIM', openedBy: 'CLIENT', createdAt: '2026-11-12T10:00:00Z' };
    renderIt('COMPLETED');
    expect(screen.queryByRole('button', { name: 'Raportează o problemă' })).toBeNull();
    expect(screen.getByText(/Ai raportat o problemă pe/)).toBeTruthy();
  });
});

// review m10: data dupa limba aplicatiei si ora Romaniei, cu luna in litere
describe('ClientFulfillment — formatul datei (m10)', () => {
  it('RO: "13 noiembrie 2028", calculat in ora Romaniei (23:30 UTC = a doua zi la Bucuresti)', () => {
    warranty = { completedAt: '2026-11-12T23:30:00Z', months: 24, endsAt: '2028-11-12T23:30:00Z', open: true };
    renderIt('COMPLETED');
    expect(screen.getByText(/până pe 13 noiembrie 2028/)).toBeTruthy();
  });

  it('EN: "November 13, 2028"', () => {
    warranty = { completedAt: '2026-11-13T10:00:00Z', months: 24, endsAt: '2028-11-13T10:00:00Z', open: true };
    render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="Europe/Bucharest">
        <ClientFulfillment requestId="r1" status="COMPLETED" />
      </NextIntlClientProvider>,
    );
    expect(screen.getByText(/until November 13, 2028/)).toBeTruthy();
  });
});