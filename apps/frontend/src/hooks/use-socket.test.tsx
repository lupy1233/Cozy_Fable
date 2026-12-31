import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Evenimentele live si ce pagini deschise se refac dupa ele. Clopotelul singur nu ajunge: propozitia mare a cererii
// („X pregătește oferta”) ar spune contrariul vestii pana la reincarcarea paginii.

type Handler = (payload?: unknown) => void;
const socket = vi.hoisted(() => {
  const on = new Map<string, Set<(payload?: unknown) => void>>();
  return {
    connected: true,
    listeners: on,
    connect: () => undefined,
    disconnect: () => undefined,
    on: (event: string, handler: Handler) => void on.set(event, (on.get(event) ?? new Set()).add(handler)),
    off: (event: string, handler: Handler) => void on.get(event)?.delete(handler),
  };
});
vi.mock('@/lib/realtime', () => ({ realtimeSocket: () => socket }));

import { AI_MESSAGES_KEY } from './use-billing';
import { AI_KEYS, CHAT3D_KEYS } from './use-quoting-ai';
import { useRealtimeSync } from './use-socket';

// ce tine deschis un client: pagina cererii lui, alta cerere, „acasă” si lista
const OPEN = {
  request: ['request', 'r1'],
  visibility: ['request', 'r1', 'visibility'],
  otherRequest: ['request', 'r2'],
  list: ['requests', 'mine'],
  todo: ['requests', 'dashboard-stats'],
  offers: ['quotes', 'request', 'r1'],
  questions: ['lifecycle', 'clarifications', 'request', 'r1'],
  otherQuestions: ['lifecycle', 'clarifications', 'request', 'r2'],
  conversations: ['chat', 'threads', 'client'],
  bell: ['notifications', 'list'],
  claims: ['claims'],
  // firma: portofelul, contoarele AI din Ofertare si proiectul deschis
  aiMessages: AI_MESSAGES_KEY,
  aiReads: AI_KEYS.usage,
  aiChat: CHAT3D_KEYS.usage,
  project: ['quoting', 'projects', 'p1'],
} as const;

function open() {
  const client = new QueryClient();
  for (const key of Object.values(OPEN)) client.setQueryData(key, {});
  const view = renderHook(() => useRealtimeSync(), {
    wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  const emit = (event: string, payload?: unknown) => {
    const handlers = [...(socket.listeners.get(event) ?? [])];
    expect(handlers, event).toHaveLength(1);
    handlers.forEach((h) => h(payload));
  };
  /** ce se incarca din nou */
  const refreshed = () => Object.entries(OPEN).flatMap(([name, key]) => (client.getQueryState(key)?.isInvalidated ? [name] : []));
  return { emit, refreshed, ...view };
}

beforeEach(() => socket.listeners.clear());

describe('useRealtimeSync — paginile clientului', () => {
  it('oferta noua: si pagina cererii, si „acasă”, si lista, nu doar clopotelul', () => {
    for (const event of ['quote.created', 'quote.updated', 'quote.expired']) {
      const { emit, refreshed, unmount } = open();
      emit(event, { requestId: 'r1' });
      expect(refreshed(), event).toEqual(expect.arrayContaining(['request', 'visibility', 'list', 'todo', 'offers', 'conversations', 'bell']));
      expect(refreshed(), event).not.toContain('otherRequest');
      unmount();
    }
  });

  it.each(['claim.created', 'request.status_changed', 'request.expired', 'request.expiry_reminder'])(
    '%s: pagina acelei cereri, cu „Cine vede cererea”, nu si a celorlalte',
    (event) => {
      const { emit, refreshed } = open();
      emit(event, { requestId: 'r1' });
      expect(refreshed()).toEqual(expect.arrayContaining(['request', 'visibility', 'list', 'todo', 'conversations', 'bell']));
      // schimbarea de status se trimite tuturor celor conectati
      expect(refreshed()).not.toContain('otherRequest');
      expect(refreshed()).not.toContain('otherQuestions');
    },
  );

  it('o preluare noua reface si lista colegilor; o schimbare de status, care ajunge la toti, nu', () => {
    const { emit, refreshed } = open();
    emit('request.status_changed', { requestId: 'r1' });
    expect(refreshed()).not.toContain('claims');
    emit('claim.created', { requestId: 'r1' });
    expect(refreshed()).toContain('claims');
  });

  it('preluarea neatribuita se anuleaza doar cu o schimbare de status: pleaca si intrebarea firmei', () => {
    const { emit, refreshed } = open();
    emit('request.status_changed', { requestId: 'r1' });
    expect(refreshed()).toContain('questions');
  });

  it('un eveniment fara id: toate cererile deschise', () => {
    const { emit, refreshed } = open();
    emit('claim.created');
    expect(refreshed()).toEqual(expect.arrayContaining(['request', 'otherRequest', 'questions', 'otherQuestions']));
  });

  it('o firma a renuntat: ofertele, conversatia inchisa si intrebarea ei se refac si ele', () => {
    const { emit, refreshed } = open();
    emit('request.company_withdrew', { requestId: 'r1' });
    expect(refreshed()).toEqual(expect.arrayContaining(['request', 'visibility', 'list', 'todo', 'offers', 'conversations', 'questions', 'bell']));
  });

  // D-OR-41: banii au ajuns → chatul 3D si citirile pornesc fara reincarcare
  it.each(['payment.confirmed', 'payment.auto_cancelled', 'subscription.expiring'])('%s: portofelul si contoarele AI, nu si proiectul la care lucreaza firma', (event) => {
    const { emit, refreshed } = open();
    emit(event);
    expect(refreshed()).toEqual(expect.arrayContaining(['aiMessages', 'aiReads', 'aiChat', 'bell']));
    expect(refreshed()).not.toContain('project');
  });

  it('la plecarea de pe pagina nu ramane niciun ascultator', () => {
    const { unmount } = open();
    unmount();
    expect([...socket.listeners].filter(([, handlers]) => handlers.size > 0).map(([event]) => event)).toEqual([]);
  });
});
