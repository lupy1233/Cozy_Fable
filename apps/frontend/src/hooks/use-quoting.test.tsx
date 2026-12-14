import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ENGINE_VERSION } from '@marketplace/pricing';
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

import { EstimateWaitError, applyCostsPermissionChange, calculateEstimateOnServer, clearQuotingMemory, projectViewState, useLivePricing, useProjectDraft, useQuotingProject } from './use-quoting';
import { BUDGET_PER_WINDOW, budgetFor } from '@/lib/quoting/calculate-scheduler';
import { savedSaver, unsavedSummary } from '@/lib/quoting/saver-registry';
import { onSessionLost } from '@/lib/session-lost';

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

function mountDraft(qc: QueryClient, readOnly = false, userId = 'u1', onLoad?: () => void) {
  return renderHook(
    () => {
      const project = useQuotingProject('p1');
      return { project, ...useProjectDraft({ projectId: 'p1', userId, project, readOnly, onLoad }) };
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
  it('revizia OR-7b: onLoad la fiecare ciorna adusa de pe server (si revizia altcuiva la o citire noua), nu la salvarea proprie', async () => {
    const s = fakeServer(draftOf([corp('k1')]));
    const onLoad = vi.fn();
    const h = mountDraft(newClient(), false, 'u1', onLoad);
    await waitFor(() => expect(h.result.current.draft).toBeDefined());
    await waitFor(() => expect(onLoad).toHaveBeenCalledTimes(1));
    act(() => h.result.current.edit((d) => widen(d, 700)));
    await waitFor(() => expect(h.result.current.save.state).toBe('saved'), { timeout: 4_000 });
    await sleep(50);
    expect(onLoad).toHaveBeenCalledTimes(1);
    // altcineva salveaza revizia urmatoare; citirea noua (revenirea in fila) o aduce
    s.draft = widen(s.draft, 900);
    s.rev += 1;
    await act(async () => { await h.result.current.project.refetch(); });
    await waitFor(() => expect(h.result.current.draft!.corpuri[0].latime).toBe(900));
    expect(onLoad).toHaveBeenCalledTimes(2);
    await act(async () => { await h.result.current.reloadFromServer(); });
    expect(onLoad).toHaveBeenCalledTimes(3);
    h.unmount();
  });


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

// runda 3 (R3-3): 404 la o recitire in fundal, cu proiectul deja incarcat
// runda 3 (R3-2, saver-cross-user-after-other-tab-logout): A are o editare nesalvata in fila asta; in alta fila A se
// deconecteaza si B se conecteaza (cookie-ul e comun filelor). Nicio cerere PUT nu duce ciorna lui A sub sesiunea lui B.
describe('alt membru in alta fila (R3-2)', () => {
  // = LOCAL_OWNER_KEY / OWNER_STORAGE_KEY (egalitatea e fixata in session-cleanup.test.ts)
  const OWNER_STORAGE_KEY = 'mm_local_owner';
  const otherTab = (owner: string | null) => {
    const oldValue = localStorage.getItem(OWNER_STORAGE_KEY);
    if (owner === null) localStorage.removeItem(OWNER_STORAGE_KEY);
    else localStorage.setItem(OWNER_STORAGE_KEY, owner);
    return { oldValue, newValue: owner };
  };
  const putsWith = (latime: number) => server.calls.filter((c) => c.method === 'PUT' && (c.body ?? '').includes(`"latime":${latime}`)).length;

  // etapa 2a (api-refresh-retry-resends-under-new-member): salvarea cere api() sa nu retrimita dupa refresh daca intre
  // timp cheia spune alt membru (api.test.ts verifica ce face api() cu raspunsul)
  it('salvarea trimite cu beforeRetry legat de membru: B conectat intre timp → retrimiterea dupa refresh nu pleaca', async () => {
    const { api } = await import('@/lib/api');
    fakeServer(draftOf([corp('k1')]));
    otherTab('u1');
    const h = mountDraft(newClient());
    await waitFor(() => expect(h.result.current.draft).toBeDefined());
    act(() => h.result.current.edit((d) => widen(d, 640)));
    await waitFor(() => expect(putsWith(640)).toBe(1), { timeout: 4_000 });
    const put = vi.mocked(api).mock.calls.find(([path, init]) => path === '/quoting/projects/p1' && init?.method === 'PUT')!;
    const opts = put[2] as { beforeRetry?: () => boolean } | undefined;
    expect(opts?.beforeRetry?.()).toBe(true);
    otherTab('u2');
    expect(opts?.beforeRetry?.()).toBe(false);
    h.unmount();
  });

  it('deconectare in alta fila, apoi B se conecteaza: editarea lui A se uita fara sa plece; fila afla de schimbare', async () => {
    const s = fakeServer(draftOf([corp('k1')]));
    const lost = vi.fn();
    // false: semnalul se numara, fara sa porneasca fereastra de 5 s a ascultatorului
    const off = onSessionLost(() => {
      lost();
      return false;
    });
    // A s-a conectat (login scrie cheia)
    localStorage.setItem(OWNER_STORAGE_KEY, 'u1');
    const h = mountDraft(newClient(), false, 'u1');
    await waitFor(() => expect(h.result.current.draft).toBeDefined());
    act(() => h.result.current.edit((d) => widen(d, 640)));
    expect(unsavedSummary().projects).toBe(1);
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: OWNER_STORAGE_KEY, ...otherTab(null) }));
    });
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: OWNER_STORAGE_KEY, ...otherTab('u2') }));
    });
    // inchiderea / ascunderea filei si intarzierea salvarii automate: nimic nu pleaca
    window.dispatchEvent(new Event('pagehide'));
    await sleep(2_200);
    expect(putsWith(640)).toBe(0);
    expect(s.puts).toBe(0);
    expect(savedSaver('u1:p1')).toBeUndefined();
    expect(unsavedSummary().projects).toBe(0);
    expect(lost).toHaveBeenCalled();
    off();
    h.unmount();
    // B lucreaza normal: o singura salvare, cu editarea lui, nimic din a lui A
    const b = mountDraft(newClient(), false, 'u2');
    await waitFor(() => expect(b.result.current.draft).toBeDefined());
    expect(b.result.current.draft!.corpuri[0].latime).toBe(600);
    act(() => b.result.current.edit((d) => widen(d, 700)));
    await waitFor(() => expect(s.puts).toBe(1), { timeout: 4_000 });
    expect(putsWith(700)).toBe(1);
    expect(putsWith(640)).toBe(0);
    b.unmount();
  });

  it('cheia spune deja alt membru cand fila (cu „cine sunt eu” vechi) deschide proiectul: nu se scrie peste ea, nimic nu pleaca, fila afla', async () => {
    const s = fakeServer(draftOf([corp('k1')]));
    const lost = vi.fn();
    const off = onSessionLost(() => {
      lost();
      return false;
    });
    localStorage.setItem(OWNER_STORAGE_KEY, 'u2');
    const h = mountDraft(newClient(), false, 'u1');
    await waitFor(() => expect(h.result.current.draft).toBeDefined());
    expect(localStorage.getItem(OWNER_STORAGE_KEY)).toBe('u2');
    act(() => h.result.current.edit((d) => widen(d, 670)));
    await sleep(2_200);
    expect(s.puts).toBe(0);
    expect(savedSaver('u1:p1')).toBeUndefined();
    expect(lost).toHaveBeenCalled();
    off();
    h.unmount();
  });

  it('alta fila a scris deja cheia lui B, evenimentul n-a sosit: inainte de trimitere cheia se reciteste; inchiderea filei nu intreaba de A', async () => {
    const s = fakeServer(draftOf([corp('k1')]));
    const h = mountDraft(newClient(), false, 'u1');
    await waitFor(() => expect(h.result.current.draft).toBeDefined());
    act(() => h.result.current.edit((d) => widen(d, 650)));
    otherTab('u2');
    const unload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(false);
    window.dispatchEvent(new Event('pagehide'));
    await sleep(2_200);
    expect(putsWith(650)).toBe(0);
    expect(s.puts).toBe(0);
    expect(savedSaver('u1:p1')).toBeUndefined();
    h.unmount();
  });

  it('sesiune refacuta (fara login in fila asta, fara cheie): deschiderea scrie proprietarul; salvarea merge ca inainte', async () => {
    const s = fakeServer(draftOf([corp('k1')]));
    expect(localStorage.getItem(OWNER_STORAGE_KEY)).toBeNull();
    const h = mountDraft(newClient(), false, 'u1');
    await waitFor(() => expect(h.result.current.draft).toBeDefined());
    expect(localStorage.getItem(OWNER_STORAGE_KEY)).toBe('u1');
    act(() => h.result.current.edit((d) => widen(d, 660)));
    await waitFor(() => expect(s.puts).toBe(1), { timeout: 4_000 });
    expect(putsWith(660)).toBe(1);
    h.unmount();
  });
});

describe('proiectul sters cat e deschis (R3-3)', () => {
  const notFound = () => new ApiError('QUOTING_PROJECT_NOT_FOUND' as never, 404, 'nu exista');

  it('ecranul: 404 inlocuieste spatiul de lucru si cand ciorna e incarcata; alte erori nu ascund un proiect incarcat', () => {
    expect(projectViewState(notFound(), true)).toEqual({ pending: false, error: expect.any(ApiError) });
    expect(projectViewState(new ApiError('NOT_FOUND' as never, 404, 'fara firma'), true).error).toBeInstanceOf(ApiError);
    expect(projectViewState(new ApiError('RATE_LIMITED' as never, 429, 'x'), true)).toEqual({ pending: false, error: null });
    expect(projectViewState(null, false)).toEqual({ pending: true, error: null });
    expect(projectViewState(null, true)).toEqual({ pending: false, error: null });
  });

  it('404 la recitire: instanta nu se arunca (editarea nu se pierde tacut); o citire reusita dupa aceea si o editare → se salveaza', async () => {
    const s = fakeServer(draftOf([corp('k1')]));
    const h = mountDraft(newClient());
    await waitFor(() => expect(h.result.current.draft).toBeDefined());
    s.getFails = notFound();
    await act(async () => {
      await h.result.current.project.refetch();
    });
    await waitFor(() => expect(h.result.current.project.isError).toBe(true));
    // instanta e tot cea inregistrata si primeste editarea (nu e aruncata)
    expect(savedSaver('u1:p1')).toBeDefined();
    act(() => h.result.current.edit((d) => widen(d, 640)));
    expect(h.result.current.save.unsaved).toBe(true);
    expect(h.result.current.draft!.corpuri[0].latime).toBe(640);
    expect(projectViewState(h.result.current.project.error, true).error).toBeInstanceOf(ApiError);
    // proiectul exista din nou (contul readaugat in firma): citirea reuseste, ecranul revine si salvarea pleaca
    s.getFails = null;
    await act(async () => {
      await h.result.current.project.refetch();
    });
    await waitFor(() => expect(h.result.current.project.isSuccess && !h.result.current.project.error).toBe(true));
    expect(projectViewState(h.result.current.project.error, true).error).toBeNull();
    act(() => h.result.current.edit((d) => widen(d, 650)));
    await waitFor(() => expect(s.puts).toBeGreaterThan(0), { timeout: 4_000 });
    await waitFor(() => expect(h.result.current.save.state).toBe('saved'), { timeout: 4_000 });
    expect(s.draft.corpuri[0].latime).toBe(650);
    h.unmount();
  });

  // etapa 2a (gone-saver-never-recovers-after-transient-404): contul scos din firma si readaugat cat se editeaza — un PUT
  // pleaca in fereastra de 404 (garda firmei: NOT_FOUND), citirea trece apoi; editarile tinute si cele noi se salveaza
  it('PUT cu 404 care trece (NOT_FOUND al garzii firmei): instanta nu e „pierduta”; dupa recitire editarile se salveaza', async () => {
    const s = fakeServer(draftOf([corp('k1')]));
    const h = mountDraft(newClient());
    await waitFor(() => expect(h.result.current.draft).toBeDefined());
    s.putFails = new ApiError('NOT_FOUND' as never, 404, 'fara firma');
    s.getFails = new ApiError('NOT_FOUND' as never, 404, 'fara firma');
    act(() => h.result.current.edit((d) => widen(d, 640)));
    await waitFor(() => expect(s.puts).toBe(1), { timeout: 4_000 });
    await waitFor(() => expect(h.result.current.save.state).toBe('error'));
    expect(savedSaver('u1:p1')!.isGone).toBe(false);
    // editarile se pot pierde: inchiderea filei si deconectarea intreaba
    expect(unsavedSummary().projects).toBe(1);
    // contul readaugat: citirea reuseste, „Reincearca” trimite editarea tinuta (cu revizia stiuta), apoi una noua
    s.putFails = null;
    s.getFails = null;
    await act(async () => {
      await h.result.current.project.refetch();
    });
    await waitFor(() => expect(h.result.current.project.isSuccess && !h.result.current.project.error).toBe(true));
    act(() => h.result.current.save.retry());
    await waitFor(() => expect(h.result.current.save.state).toBe('saved'), { timeout: 4_000 });
    expect(s.draft.corpuri[0].latime).toBe(640);
    act(() => h.result.current.edit((d) => widen(d, 650)));
    await waitFor(() => expect(s.draft.corpuri[0].latime).toBe(650), { timeout: 4_000 });
    h.unmount();
  });

  it('iesirea din proiectul sters (QUOTING_PROJECT_NOT_FOUND): instanta se uita; dupa un alt 404 ramane (editarile de salvat)', async () => {
    const s = fakeServer(draftOf([corp('k1')]));
    s.putFails = new ApiError('INTERNAL' as never, 400, 'respins');
    const h = mountDraft(newClient());
    await waitFor(() => expect(h.result.current.draft).toBeDefined());
    act(() => h.result.current.edit((d) => widen(d, 640)));
    await waitFor(() => expect(h.result.current.save.state).toBe('error'), { timeout: 4_000 });
    s.getFails = new ApiError('NOT_FOUND' as never, 404, 'fara firma');
    await act(async () => {
      await h.result.current.project.refetch();
    });
    await waitFor(() => expect(h.result.current.project.isError).toBe(true));
    h.unmount();
    expect(savedSaver('u1:p1')).toBeDefined();
    expect(unsavedSummary().projects).toBe(1);
  });

  it('iesirea din proiectul cu 404: instanta se uita (nu mai cere confirmare la inchidere / deconectare)', async () => {
    const s = fakeServer(draftOf([corp('k1')]));
    s.putFails = new ApiError('INTERNAL' as never, 400, 'respins');
    const h = mountDraft(newClient());
    await waitFor(() => expect(h.result.current.draft).toBeDefined());
    act(() => h.result.current.edit((d) => widen(d, 640)));
    await waitFor(() => expect(h.result.current.save.state).toBe('error'), { timeout: 4_000 });
    expect(unsavedSummary().projects).toBe(1);
    s.getFails = notFound();
    await act(async () => {
      await h.result.current.project.refetch();
    });
    await waitFor(() => expect(h.result.current.project.isError).toBe(true));
    h.unmount();
    expect(savedSaver('u1:p1')).toBeUndefined();
    expect(unsavedSummary().projects).toBe(0);
  });
});

// etapa 2a — estimarea pe metru pe server (cine nu vede costurile): in bugetul membrului, fara sesiunea altui membru
describe('calculateEstimateOnServer', () => {
  const est = draftOf([corp('est1')]);
  it('trimite ciorna estimarii la /estimate (runda 1: ruta ei, acces de scriere), cu verificarea membrului la retrimitere; porneste in bugetul membrului', async () => {
    server.handler = (path: string) => (path === '/quoting/projects/p1/estimate' ? { engineVersion: 'x', totals: {} } : null);
    const before = budgetFor('u1').used(Date.now());
    await calculateEstimateOnServer('p1', 'u1', est);
    const call = server.calls.find((c) => c.path === '/quoting/projects/p1/estimate')!;
    expect(call.method).toBe('POST');
    expect(JSON.parse(call.body!)).toEqual({ draft: est });
    const { api } = await import('@/lib/api');
    const opts = vi.mocked(api).mock.calls.at(-1)![2] as { beforeRetry?: () => boolean };
    expect(typeof opts.beforeRetry).toBe('function');
    expect(budgetFor('u1').used(Date.now())).toBe(before + 1);
  });

  it('bugetul plin: nu pleaca, spune pana cand; 429: bugetul asteapta cat cere serverul', async () => {
    server.handler = () => {
      throw new ApiError('RATE_LIMITED' as never, 429, 'prea multe', undefined, 30);
    };
    const t0 = Date.now();
    const err = await calculateEstimateOnServer('p1', 'u2', est).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(EstimateWaitError);
    expect((err as EstimateWaitError).until).toBeGreaterThanOrEqual(t0 + 30_000);
    expect(budgetFor('u2').nextAt(Date.now())).toBeGreaterThanOrEqual(t0 + 30_000);
    const n = server.calls.length;
    await expect(calculateEstimateOnServer('p1', 'u2', est)).rejects.toBeInstanceOf(EstimateWaitError);
    expect(server.calls.length).toBe(n);
    // bugetul plin fara 429 (alt proiect / alta fila au folosit minutul)
    const b = budgetFor('u3');
    for (let i = 0; i < BUDGET_PER_WINDOW; i++) b.record(Date.now() - 1_000);
    await expect(calculateEstimateOnServer('p1', 'u3', est)).rejects.toBeInstanceOf(EstimateWaitError);
    expect(server.calls.length).toBe(n);
  });

  it('pauza scurta a bugetului (3 s dupa calculul ciornei) se asteapta, nu se spune; renuntarea in asteptare nu trimite', async () => {
    server.handler = (path: string) => (path === '/quoting/projects/p1/estimate' ? { engineVersion: 'x', totals: {} } : null);
    budgetFor('u4').record(Date.now());
    const waits: number[] = [];
    const sleep = async (ms: number) => {
      waits.push(ms);
      vi.setSystemTime(Date.now() + ms);
    };
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      await calculateEstimateOnServer('p1', 'u4', est, { sleep });
      expect(waits).toHaveLength(1);
      expect(waits[0]).toBeGreaterThan(0);
      expect(waits[0]).toBeLessThanOrEqual(3_000);
      expect(server.calls.filter((c) => c.path === '/quoting/projects/p1/estimate')).toHaveLength(1);
      // renuntare (alta intrare / dialog inchis) in timpul asteptarii: nimic nu pleaca, bugetul ramane neatins
      const ctl = new AbortController();
      const n = server.calls.length;
      const used = budgetFor('u4').used(Date.now());
      const stop = async () => ctl.abort();
      await expect(calculateEstimateOnServer('p1', 'u4', est, { signal: ctl.signal, sleep: stop })).rejects.toMatchObject({ name: 'AbortError' });
      expect(server.calls.length).toBe(n);
      expect(budgetFor('u4').used(Date.now())).toBe(used);
    } finally {
      vi.useRealTimers();
    }
  });

  it('runda 1 2a: dialogul inchis in asteptarea bugetului (temporizatorul real): asteptarea se opreste, nimic nu pleaca', async () => {
    server.handler = () => ({ engineVersion: 'x', totals: {} });
    budgetFor('u5').record(Date.now());
    const ctl = new AbortController();
    const used = budgetFor('u5').used(Date.now());
    const t0 = Date.now();
    const p = calculateEstimateOnServer('p1', 'u5', est, { signal: ctl.signal });
    setTimeout(() => ctl.abort(), 20);
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
    // fara oprire ar fi asteptat pauza de 3 s a bugetului si ar fi trimis cererea dupa ea
    expect(Date.now() - t0).toBeLessThan(1_000);
    await new Promise((r) => setTimeout(r, 3_200));
    expect(server.calls).toHaveLength(0);
    expect(budgetFor('u5').used(Date.now())).toBe(used);
  }, 8_000);

  it('cheia browserului spune alt membru: nimic nu pleaca', async () => {
    localStorage.setItem('mm_local_owner', 'altul');
    server.handler = () => ({});
    await expect(calculateEstimateOnServer('p1', 'u1', est)).rejects.toThrow('QUOTING_OWNER_CHANGED');
    expect(server.calls).toHaveLength(0);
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

  it('runda 2 2a: calculul unei ciorne a esuat, dar o editare mai noua asteapta — fara eroare si fara „Reîncearcă” (se recalculeaza)', async () => {
    let calls = 0;
    let release: (v: unknown) => void = () => undefined;
    server.handler = ((path: string) => {
      if (path !== '/quoting/projects/p1/calculate') throw new Error(path);
      calls += 1;
      if (calls === 1) throw new ApiError('VALIDATION_FAILED' as never, 400, 'ciorna refuzata');
      return new Promise((r) => (release = r));
    }) as never;
    const a = draftOf([corp('k1', 600)]);
    const qc = newClient();
    const h = renderHook(({ draft }) => useLivePricing({ projectId: 'p1', userId: 'u-e2', draft, viewCosts: false, readOnly: false }), {
      wrapper: wrapperFor(qc),
      initialProps: { draft: a },
    });
    await waitFor(() => expect(h.result.current.error).not.toBeNull());
    expect(h.result.current.current).toBe(false);
    // o editare mai noua: inca necalculata (la coada / in zbor) — eroarea ciornei vechi nu se mai arata
    h.rerender({ draft: draftOf([corp('k1', 900)]) });
    expect(h.result.current.error).toBeNull();
    expect(h.result.current.retryAt).toBeNull();
    expect(h.result.current.current).toBe(false);
    await waitFor(() => expect(calls).toBe(2), { timeout: 6_000 });
    expect(h.result.current.error).toBeNull();
    act(() => release(sales(300)));
    await waitFor(() => expect(h.result.current.current).toBe(true));
    expect(h.result.current.pricing?.totals.final).toBe(300);
    h.unmount();
  }, 10_000);

    it('runda 1 2a: datele motorului raman in pagina doar pe drumul local — cine nu vede costurile si doar citire primesc engine === null', async () => {
    const enginePayload = { engineVersion: ENGINE_VERSION, snapshot: { catalog: { pal: [], blaturi: [] }, rules: {} }, catalogWarnings: [], today: '2026-07-22' };
    server.handler = ((path: string) => {
      if (path === '/quoting/projects/p1/engine') return enginePayload;
      if (path === '/quoting/projects/p1/calculate') return sales(100);
      throw new Error(path);
    }) as never;
    const a = draftOf([corp('k1', 600)]);
    const qc = newClient();
    const h = renderHook(({ viewCosts, readOnly }) => useLivePricing({ projectId: 'p1', userId: 'u-e1', draft: a, viewCosts, readOnly }), {
      wrapper: wrapperFor(qc),
      initialProps: { viewCosts: true, readOnly: false },
    });
    // proprietarul in acces complet: datele motorului sunt in pagina (drumul local)
    await waitFor(() => expect(h.result.current.engine).not.toBeNull());
    expect(h.result.current.path).toBe('local');
    // abonamentul expira cu pagina deschisa: datele raman in cache, dar nu mai ajung la dialog / la calcul
    h.rerender({ viewCosts: true, readOnly: true });
    expect(h.result.current.path).toBe('server');
    expect(h.result.current.engine).toBeNull();
    // angajatul fara costuri (D-OR-26 oprit): la fel
    h.rerender({ viewCosts: false, readOnly: false });
    expect(h.result.current.path).toBe('server');
    expect(h.result.current.engine).toBeNull();
    h.unmount();
  }, 10_000);
});

// OR-4 2b (D-OR-26): setarea firmei schimba permisiunea de costuri cat pagina e deschisa
describe('applyCostsPermissionChange (D-OR-26)', () => {
  const access = (viewCosts: boolean) => ({ mode: 'FULL', readOnlyReason: null, lastExpired: null, permissions: { viewCosts, manageCatalog: false }, engineVersion: ENGINE_VERSION, today: '2026-12-12', catalogStamp: 's' }) as never;

  it('costurile ascunse intre timp: datele motorului ies din memorie, restul se reciteste', () => {
    const qc = new QueryClient();
    qc.setQueryData(['quoting', 'engine', 'u1', 'p1'], { snapshot: { secret: 1 } });
    qc.setQueryData(['quoting', 'project', 'p1'], { id: 'p1' });
    qc.setQueryData(['quoting', 'access'], access(true));
    applyCostsPermissionChange(qc, access(true), access(false));
    expect(qc.getQueryData(['quoting', 'engine', 'u1', 'p1'])).toBeUndefined();
    expect(qc.getQueryState(['quoting', 'project', 'p1'])?.isInvalidated).toBe(true);
    expect(qc.getQueryState(['quoting', 'access'])?.isInvalidated).toBe(false);
  });

  it('fara schimbare nu atinge nimic', () => {
    const qc = new QueryClient();
    qc.setQueryData(['quoting', 'engine', 'u1', 'p1'], { snapshot: {} });
    qc.setQueryData(['quoting', 'project', 'p1'], { id: 'p1' });
    applyCostsPermissionChange(qc, access(true), access(true));
    applyCostsPermissionChange(qc, undefined, access(false));
    expect(qc.getQueryData(['quoting', 'engine', 'u1', 'p1'])).toBeDefined();
    expect(qc.getQueryState(['quoting', 'project', 'p1'])?.isInvalidated).toBe(false);
  });
});
