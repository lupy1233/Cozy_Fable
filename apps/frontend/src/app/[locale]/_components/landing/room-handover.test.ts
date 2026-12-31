import { beforeEach, describe, expect, it, vi } from 'vitest';
import { takeDraftContinue } from '@/components/configurator/draft-continue';
import { DRAFT_TOKEN_KEY } from '@/lib/session-cleanup';
import { CONFIGURATOR_STORAGE_KEY } from '@/stores/configurator-keys';
import { useConfiguratorStore } from '@/stores/configurator-store';
import { handOverRooms, prepareHandOver } from './room-handover';

const rooms = () => useConfiguratorStore.getState().roomInstances.map((r) => r.roomType);
const answer = (status: number, body: unknown) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })),
  );
const serverDraft = (over: object = {}) => ({ id: 'd1', status: 'DRAFT', attachments: [], configuratorState: null, directCompany: null, ...over });

beforeEach(() => {
  useConfiguratorStore.getState().reset();
  localStorage.clear();
  sessionStorage.clear();
  answer(500, {});
});

describe('camerele alese pe prima pagina intra in cererea noua', () => {
  it('browser curat: camerele sunt in cerere, iar formularul nu intreaba de o cerere inceputa', async () => {
    expect(await handOverRooms(['KITCHEN', 'BATHROOM'])).toBe(true);
    expect([...rooms()].sort()).toEqual(['BATHROOM', 'KITCHEN']);
    expect(takeDraftContinue()).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('formularul a fost doar deschis (ciorna goala pe server): camerele intra', async () => {
    localStorage.setItem(DRAFT_TOKEN_KEY, 'tok');
    answer(200, serverDraft({ configuratorState: { roomInstances: [], details: {} } }));
    expect(await handOverRooms(['LIVING'])).toBe(true);
    expect(rooms()).toEqual(['LIVING']);
    expect(localStorage.getItem(DRAFT_TOKEN_KEY)).toBe('tok');
  });

  it('ciorna de pe server nu mai exista: tokenul mort se arunca, camerele intra', async () => {
    localStorage.setItem(DRAFT_TOKEN_KEY, 'tok');
    answer(404, { code: 'REQUEST_NOT_FOUND', message: 'x' });
    expect(await handOverRooms(['OFFICE'])).toBe(true);
    expect(rooms()).toEqual(['OFFICE']);
    expect(localStorage.getItem(DRAFT_TOKEN_KEY)).toBeNull();
  });
});

describe('o cerere inceputa nu se atinge', () => {
  const untouched = async () => {
    expect(await handOverRooms(['KITCHEN'])).toBe(false);
    expect(rooms()).toEqual([]);
    expect(takeDraftContinue()).toBe(false);
  };

  it('ciorna in acest browser', async () => {
    localStorage.setItem(CONFIGURATOR_STORAGE_KEY, JSON.stringify({ state: { roomInstances: [{ roomType: 'BEDROOM' }], details: {} } }));
    await untouched();
  });

  it.each([
    ['are camere', { configuratorState: { roomInstances: [{ roomType: 'BEDROOM' }], details: {} } }],
    ['are doar detalii', { configuratorState: { roomInstances: [], details: { city: 'Brașov' } } }],
    ['are fisiere', { attachments: [{ id: 'a1' }] }],
    ['e din formularul unei firme', { directCompany: { slug: 'x', name: 'Firma A' } }],
    ['a fost deja publicata', { status: 'ACTIVE' }],
  ])('ciorna de pe server %s', async (_, over) => {
    localStorage.setItem(DRAFT_TOKEN_KEY, 'tok');
    answer(200, serverDraft(over));
    await untouched();
    expect(localStorage.getItem(DRAFT_TOKEN_KEY)).toBe('tok');
  });

  it('serverul nu raspunde: mai bine fara camerele alese decat cu cererea veche scrisa peste', async () => {
    localStorage.setItem(DRAFT_TOKEN_KEY, 'tok');
    answer(503, { code: 'SERVICE_UNAVAILABLE', message: 'x' });
    await untouched();
  });

  it('serverul tace: dupa 2,5 secunde mergem mai departe', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      localStorage.setItem(DRAFT_TOKEN_KEY, 'tok');
      vi.stubGlobal('fetch', vi.fn(() => new Promise(() => undefined)));
      const done = handOverRooms(['KITCHEN']);
      await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
      await vi.advanceTimersByTimeAsync(2500);
      expect(await done).toBe(false);
      expect(rooms()).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });
});

it('fara nicio camera nu se intampla nimic', async () => {
  expect(await handOverRooms([])).toBe(false);
  expect(takeDraftContinue()).toBe(false);
});

describe('casa intreaba din timp daca exista o cerere inceputa', () => {
  it('browser curat: nu, si fara sa intrebe serverul', async () => {
    expect(await prepareHandOver()).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('ciorna cu ceva in ea: da, iar raspunsul se foloseste si la apasare, fara a doua intrebare', async () => {
    localStorage.setItem(DRAFT_TOKEN_KEY, 'tok');
    answer(200, serverDraft({ attachments: [{ id: 'a1' }] }));
    expect(await prepareHandOver()).toBe(true);
    expect(await handOverRooms(['KITCHEN'])).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('cererea inceputa intre timp in alta fila se vede la apasare', async () => {
    expect(await prepareHandOver()).toBe(false);
    localStorage.setItem(CONFIGURATOR_STORAGE_KEY, JSON.stringify({ state: { roomInstances: [{ roomType: 'BEDROOM' }], details: {} } }));
    expect(await handOverRooms(['KITCHEN'])).toBe(false);
    expect(rooms()).toEqual([]);
  });
});
