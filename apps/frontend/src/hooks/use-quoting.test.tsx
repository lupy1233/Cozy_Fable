import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { QuotingDraft } from '@marketplace/shared';
import { ApiError } from '@/lib/api';

// OR-4 c1 runda 2 — legaturile hook-urilor spatiului de lucru (G1, G2, G5, G7): salvarea automata cu clientul de date
// curent, deschiderea fara scriere, incarcarea doar dintr-o citire reusita, revizia care nu da inapoi, pretul ciornei
// salvate in doar citire.

type Handler = (path: string, init?: { method?: string; body?: string; headers?: Record<string, string> }) => unknown;
const server = vi.hoisted(() => ({ handler: null as null | ((path: string, init?: unknown) => unknown), calls: [] as { path: string; method: string; body?: string }[] }));
vi.mock('@/lib/api', async (orig) => {
  const actual = await orig<typeof import('@/lib/api')>();
  return {
    ...actual,
    api: vi.fn(async (path: string, init?: { method?: string; body?: string }) => {
      server.calls.push({ path, method: init?.method ?? 'GET', body: init?.body });
      return server.handler!(path, init);
    }),
  };
});

import { clearQuotingMemory, useLivePricing, useProjectDraft, useQuotingProject } from './use-quoting';

const corp = (id: string, latime = 600) => ({ id, tip: 'buc_baza', latime, inaltime: 720, adancime: 560 });
const draftOf = (corpuri: ReturnType<typeof corp>[]): QuotingDraft => ({ camere: [], corpuri, extra: [], ajustari: {} }) as unknown as QuotingDraft;
const projectDto = (draft: QuotingDraft, rev: number) => ({
  id: 'p1', number: 'OF-1', legacyNumber: null, title: 'Test', status: 'DRAFT', client: { name: null, email: null, phone: null, addressText: null },
  legacyStatus: null, legacyTotal: null, recipeSet: 'v2', draftRevision: rev, draft, createdAt: 'x', updatedAt: 'x',
});

// un server in memorie: GET intoarce ciorna salvata; PUT o scrie (If-Match = revizia); fail = raspunsul fortat
function fakeServer(initial: QuotingDraft) {
  const s = { draft: initial, rev: 1, getFails: null as unknown, putFails: null as unknown, puts: 0 };
  const handler: Handler = (path, init) => {
    const method = init?.method ?? 'GET';
    if (path === '/quoting/projects/p1' && method === 'GET') {
      if (s.getFails) throw s.getFails;
      return projectDto(s.draft, s.rev);
    }
    if (path === '/quoting/projects/p1' && method === 'PUT') {
      s.puts += 1;
      if (s.putFails) throw s.putFails;
      const ifMatch = Number(String(init?.headers?.['If-Match'] ?? '').replace(/"/g, ''));
      if (ifMatch !== s.rev) throw new ApiError('QUOTING_DRAFT_CONFLICT' as never, 409, 'conflict');
      s.draft = (JSON.parse(init!.body!) as { draft: QuotingDraft }).draft;
      s.rev += 1;
      return projectDto(s.draft, s.rev);
    }
    throw new Error(`neasteptat: ${method} ${path}`);
  };
  server.handler = handler as never;
  return s;
}

const wrapperFor = (qc: QueryClient) =>
  function W({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  };
const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

function mountDraft(qc: QueryClient, readOnly = false, userId = 'u1') {
  return renderHook(
    () => {
      const project = useQuotingProject('p1');
      return { project, ...useProjectDraft({ projectId: 'p1', userId, project, readOnly }) };
    },
    { wrapper: wrapperFor(qc) },
  );
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const widen = (d: QuotingDraft, latime: number): QuotingDraft => ({ ...d, corpuri: d.corpuri.map((c, i) => (i === 0 ? { ...c, latime } : c)) }) as QuotingDraft;

beforeEach(() => {
  server.calls.length = 0;
  localStorage.clear();
});
afterEach(() => {
  clearQuotingMemory();
});

describe('useProjectDraft', () => {
  it('G2: dupa schimbarea limbii (alt QueryClient) salvarea scrie in clientul nou — ecranul nu revine la ciorna veche', async () => {
    fakeServer(draftOf([corp('k1')]));
    const first = mountDraft(newClient());
    await waitFor(() => expect(first.result.current.draft).toBeDefined());
    first.unmount();
    const qc2 = newClient();
    const h = mountDraft(qc2);
    await waitFor(() => expect(h.result.current.draft).toBeDefined());
    act(() => h.result.current.edit((d) => widen(d, 700)));
    await waitFor(() => expect(h.result.current.save.state).toBe('saved'), { timeout: 4_000 });
    expect((qc2.getQueryData(['quoting', 'project', 'p1']) as { draftRevision: number }).draftRevision).toBe(2);
    await sleep(50);
    expect(h.result.current.draft!.corpuri[0].latime).toBe(700);
    h.unmount();
  });

  it('G5: id-uri duplicate, doar citire — nicio scriere, fara „editari pastrate”, lista cu id-uri unice', async () => {
    const s = fakeServer(draftOf([corp('k1', 600), corp('k1', 900)]));
    s.putFails = new ApiError('SUBSCRIPTION_INACTIVE' as never, 403, 'expired');
    const h = mountDraft(newClient(), true);
    await waitFor(() => expect(h.result.current.draft).toBeDefined());
    await sleep(2_000);
    expect(s.puts).toBe(0);
    expect(h.result.current.heldEdits).toBe(false);
    expect(h.result.current.save.unsaved).toBe(false);
    expect(h.result.current.draft!.corpuri.map((c) => c.id)).toEqual(['k1', 'k1~2']);
    h.unmount();
  });

  it('G5: id-uri duplicate, acces complet — deschiderea nu scrie (doi membri deodata nu primesc 409); prima editare salveaza id-urile unice', async () => {
    const s = fakeServer(draftOf([corp('k1', 600), corp('k1', 900)]));
    const h = mountDraft(newClient());
    await waitFor(() => expect(h.result.current.draft).toBeDefined());
    await sleep(2_000);
    expect(s.puts).toBe(0);
    // editarea corpului al doilea (id-ul din lista) ajunge la el, nu la primul
    act(() => h.result.current.edit((d) => ({ ...d, corpuri: d.corpuri.map((c) => (c.id === 'k1~2' ? { ...c, latime: 950 } : c)) }) as QuotingDraft));
    await waitFor(() => expect(s.puts).toBe(1), { timeout: 4_000 });
    expect(s.draft.corpuri.map((c) => [c.id, c.latime])).toEqual([['k1', 600], ['k1~2', 950]]);
    h.unmount();
  });

  it('G7: citirea de la intrare esueaza, cu o versiune veche in cache — nu se arata ciorna veche ca proaspata', async () => {
    const s = fakeServer(draftOf([corp('k1')]));
    const qc = newClient();
    const a = mountDraft(qc);
    await waitFor(() => expect(a.result.current.draft).toBeDefined());
    a.unmount();
    // alt membru a salvat intre timp; citirea de la revenire esueaza (429 / retea)
    s.draft = widen(s.draft, 800);
    s.rev = 2;
    s.getFails = new ApiError('RATE_LIMITED' as never, 429, 'slow down');
    const b = mountDraft(qc);
    await waitFor(() => expect(b.result.current.project.isError).toBe(true));
    await sleep(50);
    expect(b.result.current.draft).toBeUndefined();
    b.unmount();
  });

  it('G7: „Reincarca” dupa conflict, cu citirea esuata — conflictul ramane (nu se incarca ciorna veche din cache)', async () => {
    const s = fakeServer(draftOf([corp('k1')]));
    const h = mountDraft(newClient());
    await waitFor(() => expect(h.result.current.draft).toBeDefined());
    // alt membru salveaza revizia 2; editarea noastra pleaca cu If-Match 1 → 409
    s.draft = widen(s.draft, 800);
    s.rev = 2;
    act(() => h.result.current.edit((d) => widen(d, 700)));
    await waitFor(() => expect(h.result.current.save.state).toBe('conflict'), { timeout: 4_000 });
    s.getFails = new ApiError('INTERNAL_ERROR' as never, 500, 'down');
    await act(async () => {
      await h.result.current.reloadFromServer();
    });
    expect(h.result.current.save.state).toBe('conflict');
    h.unmount();
  });

  it('G7: un raspuns mai vechi decat salvarea proprie (revizie mai mica) nu intoarce ecranul', async () => {
    const s = fakeServer(draftOf([corp('k1')]));
    const qc = newClient();
    const h = mountDraft(qc);
    await waitFor(() => expect(h.result.current.draft).toBeDefined());
    const old = s.draft;
    act(() => h.result.current.edit((d) => widen(d, 700)));
    await waitFor(() => expect(h.result.current.save.state).toBe('saved'), { timeout: 4_000 });
    // o citire pornita inainte de PUT ajunge dupa el
    act(() => {
      qc.setQueryData(['quoting', 'project', 'p1'], projectDto(old, 1));
    });
    await sleep(50);
    expect(h.result.current.draft!.corpuri[0].latime).toBe(700);
    h.unmount();
  });
});

describe('useLivePricing', () => {
  const sales = (final: number) => ({
    engineVersion: 'v',
    sales: { totals: { products: final, discount: 0, afterDiscount: final, installation: 0, transport: 0, net: final, vat: 0, final }, cabinets: [{ cabinetId: 'k1', sale: final }], warnings: [], stalePrices: [] },
    cabinets: [{ cabinetId: 'k1', quantity: 1, zone: 'base', carcass: null, front: null, layout: null, warnings: [], workHours: 1, contents: { pieces: [], hardware: [], consumables: [] } }],
    projectWarnings: [],
    workHours: 1,
  });

  it('G1: doar citire — rezultatul ciornei salvate e „al ciornei afisate”; o ciorna salvata noua se calculeaza din nou', async () => {
    let calc = 0;
    server.handler = ((path: string) => {
      if (path === '/quoting/projects/p1/calculate') return sales(100 + calc++);
      throw new Error(path);
    }) as never;
    const a = draftOf([corp('k1', 600)]);
    const qc = newClient();
    const h = renderHook(({ draft }) => useLivePricing({ projectId: 'p1', userId: 'u-g1', draft, viewCosts: false, readOnly: true }), {
      wrapper: wrapperFor(qc),
      initialProps: { draft: a },
    });
    await waitFor(() => expect(h.result.current.pricing).not.toBeNull());
    expect((h.result.current as unknown as { current: boolean }).current).toBe(true);
    // alta revizie salvata (alt continut): alt calcul, nu rezultatul vechi reluat din memorie
    h.rerender({ draft: draftOf([corp('k1', 900)]) });
    await waitFor(() => expect(server.calls.filter((c) => c.path.endsWith('/calculate')).length).toBe(2), { timeout: 6_000 });
    await waitFor(() => expect(h.result.current.pricing?.totals.final).toBe(101));
    expect((h.result.current as unknown as { current: boolean }).current).toBe(true);
    h.unmount();
  }, 10_000);
});
