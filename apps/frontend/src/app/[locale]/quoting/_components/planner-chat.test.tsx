import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NextIntlClientProvider } from 'next-intl';
import { sampleKitchenL } from '@marketplace/pricing';
import type { Chat3dResultDto, Chat3dUsageDto, QuotingDraft } from '@marketplace/shared';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ro from '@/messages/ro.json';
import { EditHistory } from '@/lib/quoting/edit-history';

// OR-7c: chatul AI din planificator. Serverul (api) e inlocuit cu raspunsuri inregistrate; niciun apel real.
const server = vi.hoisted(() => ({
  usage: null as unknown,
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
      return server.reply!(JSON.parse(String(init?.body ?? '{}')));
    }),
  };
});

import { ApiError } from '@/lib/api';
import { PlannerChat } from './planner-chat';

type AnyRec = Record<string, unknown>;
const start = sampleKitchenL() as unknown as QuotingDraft;
const usage = (o: Partial<Chat3dUsageDto> = {}): Chat3dUsageDto => ({ enabled: true, limit: 30, used: 2, periodStart: '2026-12-01', configured: true, ...o });
const result = (o: Partial<Chat3dResultDto>): Chat3dResultDto => ({ id: 'r1', reply: 'Gata.', status: 'NO_CHANGE', ops: [], refusal: null, draft: null, usage: usage({ used: 3 }), ...o });
const widened = (d: QuotingDraft) => ({ ...d, corpuri: d.corpuri.map((c) => (c.id === 'k-b2' ? { ...c, latime: 700 } : c)) }) as QuotingDraft;

let history: EditHistory<QuotingDraft>;
let setOuter: (fn: (d: QuotingDraft) => QuotingDraft) => void = () => undefined;
const now = () => (window as unknown as { __draft: QuotingDraft }).__draft;

function Harness({ readOnly = false }: { readOnly?: boolean }) {
  const [draft, setDraft] = useState(start);
  const [qc] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }));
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
      <NextIntlClientProvider locale="ro" messages={ro}>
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
  server.reply = null;
  server.calls = [];
});

describe('PlannerChat (OR-7c)', () => {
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
    expect(screen.getByText('Redimensionat — Corp bază cu uși')).toBeTruthy();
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
