import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NextIntlClientProvider } from 'next-intl';
import { sampleKitchenL } from '@marketplace/pricing';
import type { Chat3dResultDto, Chat3dUsageDto, QuotingDraft } from '@marketplace/shared';
import { useState, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import ro from '@/messages/ro.json';
import { EditHistory } from '@/lib/quoting/edit-history';

// OR-7c: chatul AI din planificator. Serverul (api) e inlocuit cu raspunsuri inregistrate; niciun apel real.
const server = vi.hoisted(() => ({
  usage: null as unknown,
  company: null as unknown,
  reply: null as null | ((body: Record<string, unknown>) => Promise<unknown>),
  calls: [] as { path: string; init?: RequestInit }[],
}));
vi.mock('@/lib/api', async (orig) => {
  const mod = await orig<typeof import('@/lib/api')>();
  return {
    ...mod,
    api: vi.fn(async (path: string, init?: RequestInit) => {
      server.calls.push({ path, init });
      if (path === '/quoting/ai/chat3d/usage') {
        if (server.usage instanceof Error) throw server.usage;
        return server.usage;
      }
      if (path === '/companies/me') return server.company;
      return server.reply!(JSON.parse(String(init?.body ?? '{}')));
    }),
  };
});

vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href, ...rest }: { children: ReactNode; href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import { ApiError } from '@/lib/api';
import { PlannerChat } from './planner-chat';

type AnyRec = Record<string, unknown>;
const start = sampleKitchenL() as unknown as QuotingDraft;
const usage = (o: Partial<Chat3dUsageDto> = {}): Chat3dUsageDto => ({ enabled: true, limit: 30, used: 2, periodStart: '2026-12-01', configured: true, pack: { balance: 0, perUse: 1, canBuy: false }, ...o });
const result = (o: Partial<Chat3dResultDto>): Chat3dResultDto => ({ id: 'r1', reply: 'Gata.', status: 'NO_CHANGE', ops: [], refusal: null, draft: null, usage: usage({ used: 3 }), ...o });
const widened = (d: QuotingDraft) => ({ ...d, corpuri: d.corpuri.map((c) => (c.id === 'k-b2' ? { ...c, latime: 700 } : c)) }) as QuotingDraft;

let history: EditHistory<QuotingDraft>;
let setOuter: (fn: (d: QuotingDraft) => QuotingDraft) => void = () => undefined;
let cache: QueryClient;
const now = () => (window as unknown as { __draft: QuotingDraft }).__draft;

function Harness({ readOnly = false, locale = 'ro' }: { readOnly?: boolean; locale?: 'ro' | 'en' }) {
  const [draft, setDraft] = useState(start);
  // ca in aplicatie (lib/providers): fara recitire la intoarcerea in fila, daca citirea nu o cere ea insasi
  const [qc] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000, refetchOnWindowFocus: false } } }));
  cache = qc;
  (window as unknown as { __draft: QuotingDraft }).__draft = draft;
  setOuter = (fn) => setDraft(fn);
  const edit = (fn: (d: QuotingDraft) => QuotingDraft) =>
    setDraft((d) => {
      const next = fn(d);
      if (next !== d) history.record(d, null);
      return next;
    });
  return (
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale={locale} messages={locale === 'ro' ? ro : en}>
        <PlannerChat projectId="p1" draft={draft} roomId="bucatarie-l" readOnly={readOnly} edit={edit} />
      </NextIntlClientProvider>
    </QueryClientProvider>
  );
}
const type = (text: string) => {
  fireEvent.change(screen.getByTestId('planner-chat-input'), { target: { value: text } });
  fireEvent.click(screen.getByTestId('planner-chat-send'));
};

beforeEach(() => {
  history = new EditHistory<QuotingDraft>();
  server.usage = usage();
  server.company = { myRole: 'OWNER', permissions: ['QUOTING_USE', 'BILLING_MANAGE'] };
  server.reply = null;
  server.calls = [];
});

describe('PlannerChat (OR-7c)', () => {
  it('dupa un mesaj trimis si dupa raspuns, chatul vine la vedere; cine s-a intors intre timp la scena ramane acolo', async () => {
    const { container } = render(<Harness />);
    await screen.findByTestId('planner-chat-usage');
    // rama vederii 3D (aici, parintele chatului) arata 500 px dintr-un continut care creste
    let top = 0;
    let tall = 800;
    Object.defineProperties(container, { clientHeight: { get: () => 500 }, scrollHeight: { get: () => tall }, scrollTop: { get: () => top } });
    const reveal = vi.fn(() => {
      top = tall - 500;
    });
    screen.getByTestId('planner-chat').scrollIntoView = reveal;
    let answer: (r: Chat3dResultDto) => void = () => undefined;
    server.reply = () => new Promise((resolve) => (answer = resolve));

    type('Mută corpul');
    expect(reveal).toHaveBeenCalledTimes(1);
    const sent = () => server.calls.filter((c) => c.init?.method === 'POST').length;
    await waitFor(() => expect(sent()).toBe(1));
    top = 0;
    tall = 900;
    await act(async () => answer(result({ reply: 'Primul răspuns.' })));
    await screen.findByText('Primul răspuns.');
    expect(reveal).toHaveBeenCalledTimes(1);

    type('Încă o dată');
    expect(reveal).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(sent()).toBe(2));
    tall = 1000;
    await act(async () => answer(result({ reply: 'Al doilea răspuns.' })));
    await screen.findByText('Al doilea răspuns.');
    expect(reveal).toHaveBeenCalledTimes(3);
  });

  it('D-OR-37: sub campul de scris, avertismentul „Nu scrie aici datele clientului”, legat de camp', () => {
    render(<Harness />);
    const warn = screen.getByTestId('planner-chat-no-client-data');
    expect(warn).toHaveTextContent('Nu scrie aici datele clientului (nume, telefon, e-mail, adresă).');
    expect(screen.getByTestId('planner-chat-input')).toHaveAttribute('aria-describedby', warn.id);
  });

  it('un raspuns aplicat = o singura editare (un pas de anulare); anularea readuce ciorna', async () => {
    server.reply = async () => result({ status: 'APPLIED', reply: 'Am îngustat corpul.', ops: [{ op: 'REDIMENSIONEAZA', cabinetId: 'k-b2', label: 'Corp bază cu uși' }], draft: widened(start) });
    render(<Harness />);
    await screen.findByTestId('planner-chat-usage');
    expect(screen.getByTestId('planner-chat-usage').textContent).toContain('2 / 30');
    type('corpul de 90 să fie de 70');
    await screen.findByText(/Am aplicat o schimbare/);
    expect((now().corpuri.find((c) => c.id === 'k-b2') as AnyRec).latime).toBe(700);
    expect(history.canUndo).toBe(true);
    expect(history.undo(now())).toEqual(start);
    expect(history.canUndo).toBe(false);
    expect(screen.getByText('Am îngustat corpul.')).toBeTruthy();
    expect(screen.getByText('Redimensionat: Corp bază cu uși')).toBeTruthy();
    expect(screen.getByTestId('planner-chat-usage').textContent).toContain('3 / 30');
    // cererea: mesajul, ciorna de acum, camera deschisa, cheie de idempotenta
    const post = server.calls.find((c) => c.path === '/quoting/projects/p1/ai/chat3d')!;
    expect(JSON.parse(String(post.init!.body))).toMatchObject({ message: 'corpul de 90 să fie de 70', roomId: 'bucatarie-l', draft: { corpuri: expect.any(Array) } });
    expect((post.init!.headers as Record<string, string>)['Idempotency-Key']).toMatch(/[0-9a-f-]{36}/);
  });

  it('refuz: ciorna neschimbata, fara pas de anulare, motivul pe intelesul firmei', async () => {
    server.reply = async () => result({ status: 'REFUSED', refusal: { index: 1, op: 'MUTA', reason: 'OVERLAP', cabinetId: 'k-b2' } });
    render(<Harness />);
    await screen.findByTestId('planner-chat-usage');
    type('mută corpul peste chiuvetă');
    await screen.findByText(/pasul 2 nu se poate face \(s-ar suprapune cu alt corp\)/);
    expect(now()).toBe(start);
    expect(history.canUndo).toBe(false);
  });

  it('proiectul schimbat cat a asteptat raspunsul: nu se aplica (editarile noi raman)', async () => {
    let resolve!: (v: unknown) => void;
    server.reply = () => new Promise((r) => { resolve = r; });
    render(<Harness />);
    await screen.findByTestId('planner-chat-usage');
    type('mută frigiderul');
    await waitFor(() => expect(typeof resolve).toBe('function'));
    const mine = { ...start, corpuri: start.corpuri.slice(1) } as QuotingDraft;
    act(() => setOuter(() => mine));
    await act(async () => resolve(result({ status: 'APPLIED', ops: [{ op: 'MUTA', cabinetId: 'k-a5', label: 'x' }], draft: widened(start) })));
    await screen.findByText(/Proiectul s-a schimbat/);
    expect(now()).toBe(mine);
  });

  it('la limita: mesajul clar, fara camp de scris si fara trimitere', async () => {
    server.usage = usage({ used: 30, limit: 30 });
    render(<Harness />);
    await screen.findByText(/Ai folosit toate cele 30 de mesaje AI ale lunii|Ai folosit toate cele 30 mesaje AI ale lunii/);
    expect(screen.queryByTestId('planner-chat-input')).toBeNull();
    expect(server.calls.every((c) => c.path === '/quoting/ai/chat3d/usage')).toBe(true);
  });

  it('limita atinsa intre timp (403 de la server): acelasi mesaj clar; furnizorul cazut: „nu s-a numarat”', async () => {
    server.reply = async () => { throw new ApiError('PLAN_LIMIT_REACHED', 403, 'limit'); };
    render(<Harness />);
    await screen.findByTestId('planner-chat-usage');
    type('mută frigiderul');
    await screen.findByText(/Ai folosit toate cele 30/);
    server.reply = async () => { throw new ApiError('AI_PROVIDER_UNAVAILABLE', 503, 'down'); };
    server.usage = usage();
    await waitFor(() => expect((screen.queryByTestId('planner-chat-input') as HTMLTextAreaElement | null)?.disabled).toBe(false));
    type('mută frigiderul');
    await screen.findByText(/Mesajul nu s-a numărat/);
    expect(now()).toBe(start);
  });

  it('cheia lipsa sau planul fara chat: explicatia, fara camp de scris', async () => {
    server.usage = usage({ configured: false });
    const { unmount } = render(<Harness />);
    await screen.findByText('Asistentul AI nu e disponibil acum.');
    unmount();
    server.usage = usage({ enabled: false, limit: 0 });
    render(<Harness />);
    await screen.findByText('Abonamentul nu include asistentul AI pe 3D.');
    expect(screen.queryByTestId('planner-chat-input')).toBeNull();
  });

  it('consumul nu se poate citi (revizie): chatul spune ca nu e disponibil, nu ramane oprit fara explicatie', async () => {
    server.usage = new ApiError('INTERNAL_ERROR', 500, 'down');
    render(<Harness />);
    expect((await screen.findByTestId('planner-chat-blocked')).textContent).toMatch(/Mesajul nu s-a numărat|nu e disponibil/);
    expect(screen.queryByTestId('planner-chat-input')).toBeNull();
  });

  it('doar citire: chatul nu scrie si nu intreaba serverul', () => {
    render(<Harness readOnly />);
    expect(screen.getByTestId('planner-chat-blocked').textContent).toContain('Doar citire');
    expect(server.calls).toHaveLength(0);
  });
});

describe('PlannerChat: mesajele cumparate (D-OR-41)', () => {
  const EMPLOYEE = { myRole: 'EMPLOYEE_MANAGED', permissions: ['QUOTING_USE'] };
  const OVER = 'Mesajele din abonament s-au terminat luna asta și se refac pe 1 ianuarie. Nu ai mesaje cumpărate.';
  const over = (balance: number, canBuy = true): Chat3dUsageDto => usage({ used: 30, pack: { balance, perUse: 1, canBuy } });
  const chat = () => screen.getByTestId('planner-chat');
  const input = () => screen.getByTestId<HTMLTextAreaElement>('planner-chat-input');
  const reads = () => server.calls.filter((c) => c.path === '/quoting/ai/chat3d/usage').length;
  /** serverul refuza: un coleg a folosit intre timp ultimele mesaje; `after` = ce arata contorul la recitire */
  const refuseWith = (packBalance: number, after: Chat3dUsageDto) => {
    server.reply = async () => {
      server.usage = after;
      throw new ApiError('PLAN_LIMIT_REACHED', 403, 'x', { feature: 'AI_3D_CHAT', limit: 30, periodStart: '2026-12-01', packBalance, packPerUse: 1 });
    };
  };

  it('in timpul lunii: contorul de pana acum si, daca sunt, cate s-au cumparat', async () => {
    server.usage = usage({ pack: { balance: 42, perUse: 1, canBuy: true } });
    render(<Harness />);
    expect(await screen.findByTestId('planner-chat-usage')).toHaveTextContent(/^2 \/ 30 de mesaje luna aceasta \+ 42 cumpărate$/);
    expect(screen.queryByTestId('ai-allowance')).toBeNull();
  });

  it('luna terminata, platesc cele cumparate: se spune inainte de trimitere, iar chatul merge; dupa trimitere se recitesc si portofelul, si celalalt contor', async () => {
    server.usage = over(42);
    server.reply = async () => result({ usage: over(41) });
    render(<Harness />);
    const wallet = [['billing', 'ai-messages'], ['billing', 'ai-messages', 'history'], ['quoting', 'ai-usage']];
    for (const key of wallet) cache.setQueryData(key, {});
    expect(await screen.findByTestId('ai-allowance')).toHaveTextContent('Mesajele din abonament s-au terminat luna asta. Se folosesc cele cumpărate: mai ai 42.');
    expect(screen.queryByTestId('planner-chat-usage')).toBeNull(); // propozitia tine locul contorului lunii
    type('mută frigiderul');
    await screen.findByText('Gata.');
    expect(screen.getByTestId('ai-allowance')).toHaveTextContent('mai ai 41.');
    for (const key of wallet) expect(cache.getQueryState(key)?.isInvalidated).toBe(true);
    expect(reads()).toBe(1); // contorul propriu a venit cu raspunsul
  });

  it('nu mai sunt nici cumparate, proprietarul: cand se reface luna si legatura catre portofel, in fila noua', async () => {
    server.usage = over(0);
    render(<Harness />);
    const link = await screen.findByRole('link', { name: 'Cumpără mesaje (se deschide în filă nouă)' });
    expect(link).toHaveAttribute('href', '/marketplace/wallet#ai-messages');
    expect(link).toHaveAttribute('target', '_blank');
    expect(chat()).toHaveTextContent(OVER);
    expect(chat()).not.toHaveTextContent(/Ai folosit toate|Doar proprietarul/);
    expect(screen.queryByTestId('planner-chat-input')).toBeNull();
  });

  it('nu mai sunt nici cumparate, angajatul: cine poate cumpara, fara legatura (RO + EN)', async () => {
    server.usage = over(0);
    server.company = EMPLOYEE;
    const { unmount } = render(<Harness />);
    expect(await screen.findByText(/Doar proprietarul sau un manager al firmei poate cumpăra mesaje\./)).toHaveTextContent(OVER);
    expect(screen.queryByRole('link')).toBeNull();
    unmount();
    render(<Harness locale="en" />);
    expect(await screen.findByText(/Only the owner or a manager can buy messages\./)).toHaveTextContent('The messages in your plan are used up for this month and start again on January 1. You have no bought messages.');
  });

  it('nimic cumparat si nimic in vanzare: exact ecranul de dinainte, pentru proprietar si pentru angajat', async () => {
    server.usage = over(0, false);
    for (const company of [server.company, EMPLOYEE]) {
      server.company = company;
      const { unmount } = render(<Harness />);
      expect((await screen.findByTestId('planner-chat-blocked')).textContent).toBe('Ai folosit toate cele 30 de mesaje AI ale lunii. Limita se reface la începutul lunii viitoare.');
      expect(screen.getByTestId('planner-chat-usage').textContent!.trim()).toBe('30 / 30 de mesaje luna aceasta');
      expect(screen.queryByRole('link')).toBeNull();
      expect(chat()).not.toHaveTextContent(/cumpăr/i);
      unmount();
    }
    expect(server.calls.some((c) => c.path === '/companies/me')).toBe(false);
  });

  it('limita lunara 0: merge doar cu mesaje cumparate, fara „0 / 0” si fara „s-au terminat”', async () => {
    server.usage = usage({ limit: 0, used: 0, pack: { balance: 5, perUse: 1, canBuy: false } });
    const { unmount } = render(<Harness />);
    expect(await screen.findByTestId('ai-allowance')).toHaveTextContent('Abonamentul nu include mesaje lunare. Se folosesc cele cumpărate: mai ai 5.');
    expect(chat()).not.toHaveTextContent(/0 \/ 0|terminat/);
    expect(input()).toBeEnabled();
    unmount();
    server.usage = usage({ limit: 0, used: 0 }); // nimic cumparat, nimic in vanzare
    render(<Harness />);
    await screen.findByText('Abonamentul nu include asistentul AI pe 3D.');
    expect(chat()).not.toHaveTextContent(/0 \/ 0|cumpăr/);
  });

  it('refuz sosit dupa trimitere: motivul cu cifrele serverului, contorul recitit, iar mesajul ramane in caseta', async () => {
    server.usage = over(1);
    refuseWith(0, over(0));
    render(<Harness />);
    await screen.findByTestId('ai-allowance');
    type('  mută frigiderul la stânga ');
    expect(await screen.findByText('Mesajul nu a plecat: nu mai erau mesaje, nici din abonament, nici cumpărate.')).toBeInTheDocument();
    await screen.findByTestId('ai-buy'); // contorul recitit: nu mai e nimic de folosit
    expect(chat()).toHaveTextContent(OVER);
    expect(input()).toHaveValue('  mută frigiderul la stânga ');
    expect(input()).toBeEnabled(); // se poate copia sau schimba; doar trimiterea asteapta
    expect(screen.getByTestId('planner-chat-send')).toBeDisabled();
    expect(screen.queryByTestId('planner-chat-me')).toBeNull(); // nu apare si ca mesaj trimis
    expect(server.calls.filter((c) => c.path.endsWith('/ai/chat3d'))).toHaveLength(1);
    fireEvent.submit(input().form!);
    expect(server.calls.filter((c) => c.path.endsWith('/ai/chat3d'))).toHaveLength(1);
  });

  it('acelasi refuz la o firma fara pachete (serverul trimite „0 cumparate”): textul de dinainte, mesajul ramane in caseta', async () => {
    server.usage = usage({ used: 29 });
    refuseWith(0, over(0, false));
    render(<Harness />);
    await screen.findByTestId('planner-chat-usage');
    type('mută frigiderul');
    expect(await screen.findByTestId('planner-chat-system')).toHaveTextContent('Ai folosit toate cele 30 de mesaje AI ale lunii. Limita se reface la începutul lunii viitoare.');
    await screen.findByTestId('planner-chat-blocked');
    expect(input()).toHaveValue('mută frigiderul');
    expect(chat()).not.toHaveTextContent(/cumpăr/i);
  });

  it('AI-ul nu raspunde: mesajul se intoarce in caseta si se poate retrimite', async () => {
    server.reply = async () => { throw new ApiError('AI_PROVIDER_UNAVAILABLE', 503, 'down'); };
    render(<Harness />);
    await screen.findByTestId('planner-chat-usage');
    type('mută frigiderul');
    await screen.findByText(/Mesajul nu s-a numărat/);
    expect(input()).toHaveValue('mută frigiderul');
    server.reply = async () => result({});
    fireEvent.click(screen.getByTestId('planner-chat-send'));
    await screen.findByText('Gata.');
    expect(input()).toHaveValue('');
  });

  it('proiectul devine doar citire cu contorul deja citit: motivul acela, nimic despre mesaje cumparate', async () => {
    server.usage = over(42);
    const { rerender } = render(<Harness />);
    await screen.findByTestId('ai-allowance');
    rerender(<Harness readOnly />);
    expect(screen.getByTestId('planner-chat-blocked')).toHaveTextContent('Doar citire');
    expect(chat()).not.toHaveTextContent(/cumpăr/i);
    expect(screen.queryByTestId('planner-chat-input')).toBeNull();
  });

  it('intoarcerea din fila portofelului, dupa cumparare: contorul e proaspat si chatul porneste', async () => {
    server.usage = over(0);
    render(<Harness />);
    await screen.findByTestId('ai-buy');
    server.usage = over(50);
    act(() => { window.dispatchEvent(new Event('visibilitychange')); });
    await waitFor(() => expect(screen.getByTestId('ai-allowance')).toHaveTextContent('Se folosesc cele cumpărate: mai ai 50.'));
    expect(input()).toBeEnabled();
    expect(screen.queryByTestId('ai-buy')).toBeNull();
  });
});
