import { describe, expect, it, vi } from 'vitest';
import {
  BUDGET_PER_WINDOW,
  BUDGET_WINDOW_MS,
  CallBudget,
  CalculateScheduler,
  FALLBACK_429_MS,
  MAX_BLOCK_MS,
  MIN_GAP_MS,
  RELEASE_MS,
  RETRY_BASE_MS,
  RETRY_MAX_ATTEMPTS,
  RETRY_MAX_MS,
  type BudgetMessage,
} from './calculate-scheduler';

// OR-4 — calculul pe server pentru cine nu vede costurile: ciorna intreaga, o cerere in zbor, ≥ 3 s intre porniri,
// ultima ciorna castiga, Retry-After la 429.
function harness(extra: { keyOf?: (d: { v: number } | undefined) => string } = {}) {
  let t = 0;
  const timers: { at: number; fn: () => void; id: number }[] = [];
  let nextId = 1;
  const calls: { draft: unknown; resolve: (v: unknown) => void; reject: (e: unknown) => void; at: number }[] = [];
  const results: unknown[] = [];
  const errors: unknown[] = [];
  const busy: boolean[] = [];
  const s = new CalculateScheduler<{ v: number }, string>({
    send: (draft) =>
      new Promise<string>((resolve, reject) => {
        calls.push({ draft, resolve: resolve as (v: unknown) => void, reject, at: t });
      }),
    onResult: (r) => results.push(r),
    onError: (e) => errors.push(e),
    onBusy: (b) => busy.push(b),
    keyOf: extra.keyOf,
    now: () => t,
    setTimer: (fn, ms) => {
      const id = nextId++;
      timers.push({ at: t + ms, fn, id });
      return id;
    },
    clearTimer: (h) => {
      const i = timers.findIndex((x) => x.id === h);
      if (i >= 0) timers.splice(i, 1);
    },
  });
  const flush = async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  };
  const advance = async (ms: number) => {
    const end = t + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const due = timers[0];
      if (!due || due.at > end) break;
      timers.shift();
      t = due.at;
      due.fn();
      await flush();
    }
    t = end;
    await flush();
  };
  return { s, calls, results, errors, busy, flush, advance, time: () => t };
}

describe('CalculateScheduler (OR-4)', () => {
  it('trimite ciorna intreaga; o singura cerere in zbor; ≥ 3 s intre porniri chiar daca raspunsul e rapid', async () => {
    const h = harness();
    h.s.request({ v: 1 });
    expect(h.calls).toHaveLength(1);
    expect(h.calls[0].draft).toEqual({ v: 1 });
    h.s.request({ v: 2 });
    expect(h.calls).toHaveLength(1); // a doua asteapta: prima e in zbor
    h.calls[0].resolve('r1');
    await h.flush();
    expect(h.calls).toHaveLength(1); // raspuns rapid, dar nu au trecut 3 s
    await h.advance(MIN_GAP_MS - 1);
    expect(h.calls).toHaveLength(1);
    await h.advance(1);
    expect(h.calls).toHaveLength(2);
    expect(h.calls[1].draft).toEqual({ v: 2 });
    expect(h.calls[1].at - h.calls[0].at).toBeGreaterThanOrEqual(MIN_GAP_MS);
  });

  it('ultima ciorna castiga: raspunsul pentru o ciorna depasita nu se afiseaza; ciornele intermediare nu pleaca', async () => {
    const h = harness();
    h.s.request({ v: 1 });
    h.s.request({ v: 2 });
    h.s.request({ v: 3 });
    h.calls[0].resolve('vechi');
    await h.advance(MIN_GAP_MS);
    expect(h.results).toEqual([]);
    expect(h.calls.map((c) => c.draft)).toEqual([{ v: 1 }, { v: 3 }]);
    h.calls[1].resolve('nou');
    await h.flush();
    expect(h.results).toEqual(['nou']);
    expect(h.busy.at(-1)).toBe(false);
  });

  it('429 cu Retry-After: asteapta exact cat cere serverul, apoi retrimite aceeasi ciorna', async () => {
    const h = harness();
    h.s.request({ v: 1 });
    h.calls[0].reject({ status: 429, retryAfterSec: 7 });
    await h.flush();
    await h.advance(6_999);
    expect(h.calls).toHaveLength(1);
    await h.advance(1);
    expect(h.calls).toHaveLength(2);
    expect(h.calls[1].draft).toEqual({ v: 1 });
    expect(h.errors).toEqual([]);
  });

  it('429 fara antet: asteptarea implicita; o ciorna noua venita intre timp pleaca in locul celei refuzate', async () => {
    const h = harness();
    h.s.request({ v: 1 });
    h.calls[0].reject({ status: 429 });
    await h.flush();
    h.s.request({ v: 2 });
    await h.advance(FALLBACK_429_MS - 1);
    expect(h.calls).toHaveLength(1);
    await h.advance(1);
    expect(h.calls.map((c) => c.draft)).toEqual([{ v: 1 }, { v: 2 }]);
  });

  it('modul doar citire: cererea pleaca fara ciorna (serverul calculeaza ciorna salvata)', () => {
    const h = harness();
    h.s.request(undefined);
    expect(h.calls).toHaveLength(1);
    expect(h.calls[0].draft).toBeUndefined();
  });

  it('alta eroare: raportata, fara reincercare in bucla', async () => {
    const h = harness();
    h.s.request({ v: 1 });
    h.calls[0].reject({ status: 400 });
    await h.flush();
    await h.advance(60_000);
    expect(h.errors).toHaveLength(1);
    expect(h.calls).toHaveLength(1);
  });

  it('dupa dispose nu mai pleaca nimic si nu se afiseaza nimic', async () => {
    const h = harness();
    h.s.request({ v: 1 });
    h.s.request({ v: 2 });
    h.s.dispose();
    h.calls[0].resolve('r');
    await h.advance(60_000);
    expect(h.calls).toHaveLength(1);
    expect(h.results).toEqual([]);
  });

  it('aceeasi ciorna ceruta de doua ori (montarea dubla din StrictMode) pleaca o singura data; bind muta rezultatele', async () => {
    const send = vi.fn().mockResolvedValue('ok');
    const first: string[] = [];
    const second: string[] = [];
    const s = new CalculateScheduler<{ v: number }, string>({ send, onResult: (r) => first.push(r), keyOf: (d) => JSON.stringify(d ?? null) });
    s.request({ v: 1 });
    s.bind({ onResult: (r) => second.push(r) });
    s.request({ v: 1 });
    await Promise.resolve();
    await Promise.resolve();
    expect(send).toHaveBeenCalledTimes(1);
    expect(first).toEqual([]);
    expect(second).toEqual(['ok']);
    s.dispose();
  });

  it('montare din nou cu aceeasi ciorna: rezultatul pastrat se reia fara cerere; dupa release + RELEASE_MS pleaca din nou', async () => {
    const h = harness({ keyOf: (d: { v: number } | undefined) => JSON.stringify(d ?? null) });
    h.s.request({ v: 1 });
    h.calls[0].resolve('r1');
    await h.flush();
    const again: string[] = [];
    h.s.release();
    h.s.bind({ onResult: (r) => again.push(r as string) });
    h.s.request({ v: 1 });
    expect(h.calls).toHaveLength(1);
    expect(again).toEqual(['r1']);
    h.s.release();
    await h.advance(RELEASE_MS);
    h.s.bind({ onResult: () => undefined });
    h.s.request({ v: 1 });
    await h.advance(MIN_GAP_MS);
    expect(h.calls).toHaveLength(2);
  });

  it('dupa o eroare definitiva, aceeasi ciorna se poate cere din nou', async () => {
    const h = harness();
    h.s.request({ v: 1 });
    h.calls[0].reject({ status: 400 });
    await h.flush();
    h.s.request({ v: 1 });
    await h.advance(MIN_GAP_MS);
    expect(h.calls).toHaveLength(2);
  });

  it('cu ceasul real: implicit setTimeout (fara injectare)', async () => {
    vi.useFakeTimers();
    try {
      const send = vi.fn().mockResolvedValue('ok');
      const s = new CalculateScheduler<number, string>({ send, onResult: () => undefined });
      s.request(1);
      s.request(2);
      await vi.advanceTimersByTimeAsync(MIN_GAP_MS);
      expect(send.mock.calls.map((c) => c[0])).toEqual([1, 2]);
      s.dispose();
    } finally {
      vi.useRealTimers();
    }
  });
});

/* ------------------------------ bugetul membrului (calc-gap-equals-rate-limit) ------------------------------ */
// un ceas comun pentru mai multe programatoare (doua proiecte / doua taburi ale aceluiasi membru)
function clock() {
  let t = 0;
  let nextId = 1;
  const timers: { at: number; fn: () => void; id: number }[] = [];
  const flush = async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  };
  return {
    now: () => t,
    setTimer: (fn: () => void, ms: number) => {
      const id = nextId++;
      timers.push({ at: t + ms, fn, id });
      return id;
    },
    clearTimer: (h: unknown) => {
      const i = timers.findIndex((x) => x.id === h);
      if (i >= 0) timers.splice(i, 1);
    },
    flush,
    // ceasul de perete mutat (corectura); temporizatoarele sunt relative, deci se muta cu el
    shift(ms: number) {
      t += ms;
      for (const x of timers) x.at += ms;
    },
    async advance(ms: number) {
      const end = t + ms;
      for (;;) {
        timers.sort((a, b) => a.at - b.at);
        const due = timers[0];
        if (!due || due.at > end) break;
        timers.shift();
        t = due.at;
        due.fn();
        await flush();
      }
      t = end;
      await flush();
    },
  };
}

function project(c: ReturnType<typeof clock>, budget: CallBudget) {
  const starts: number[] = [];
  const errors: { e: unknown; retrying: boolean }[] = [];
  const waits: (number | null)[] = [];
  const s = new CalculateScheduler<{ v: number }, string>({
    send: () => {
      starts.push(c.now());
      return Promise.resolve('ok');
    },
    keyOf: (d) => JSON.stringify(d),
    onResult: () => undefined,
    onError: (e, _d, info) => errors.push({ e, retrying: info.retrying }),
    onWait: (u) => waits.push(u),
    budget,
    now: c.now,
    setTimer: c.setTimer,
    clearTimer: c.clearTimer,
  });
  return { s, starts, errors, waits };
}

// cele mai multe porniri in orice fereastra de un minut
const maxInWindow = (starts: number[]) => Math.max(0, ...starts.map((a) => starts.filter((b) => b >= a && b < a + BUDGET_WINDOW_MS).length));

describe('CallBudget — bugetul membrului', () => {
  it('editare continua (o ciorna noua la fiecare secunda, 3 minute): cel mult 15 porniri in orice minut, sub limita de 20', async () => {
    const c = clock();
    const p = project(c, new CallBudget());
    for (let i = 0; i < 180; i++) {
      p.s.request({ v: i });
      await c.advance(1_000);
    }
    await c.advance(BUDGET_WINDOW_MS);
    expect(maxInWindow(p.starts)).toBeLessThanOrEqual(BUDGET_PER_WINDOW);
    expect(maxInWindow(p.starts)).toBeLessThan(20);
    // pretul nu ingheata: nicio pauza de un minut intre doua porniri
    const gaps = p.starts.slice(1).map((s, i) => s - p.starts[i]);
    expect(Math.max(...gaps)).toBeLessThan(10_000);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(MIN_GAP_MS);
  });

  it('a 16-a pornire din acelasi minut asteapta; ritmul adaptiv creste pauza inainte de capat', () => {
    const b = new CallBudget();
    for (let i = 0; i < BUDGET_PER_WINDOW; i++) b.record(i * MIN_GAP_MS);
    const now = BUDGET_PER_WINDOW * MIN_GAP_MS;
    // plin: urmatoarea dupa ce iese din fereastra prima pornire (la 0 + 60 s)
    expect(b.nextAt(now)).toBe(BUDGET_WINDOW_MS);
    const half = new CallBudget();
    for (let i = 0; i < 8; i++) half.record(i * MIN_GAP_MS);
    // 8 din 15 folosite la 21 s: 7 ramase pe 39 s pana iese prima → pauza > 3 s
    expect(half.nextAt(21_000) - 21_000).toBeGreaterThan(MIN_GAP_MS);
  });

  it('doua proiecte ale aceluiasi membru (sau doua taburi) impart bugetul: impreuna tot cel mult 15 pe minut', async () => {
    const c = clock();
    const budget = new CallBudget();
    const a = project(c, budget);
    const b = project(c, budget);
    for (let i = 0; i < 120; i++) {
      a.s.request({ v: i });
      b.s.request({ v: 1000 + i });
      await c.advance(1_000);
    }
    await c.advance(BUDGET_WINDOW_MS);
    const all = [...a.starts, ...b.starts].sort((x, y) => x - y);
    expect(maxInWindow(all)).toBeLessThanOrEqual(BUDGET_PER_WINDOW);
    // amandoua primesc pret (niciunul nu e infometat)
    expect(a.starts.length).toBeGreaterThan(5);
    expect(b.starts.length).toBeGreaterThan(5);
  });

  it('taburile: pornirile si asteptarea dupa 429 trec prin canal la celalalt buget', () => {
    const listeners: ((m: BudgetMessage) => void)[] = [];
    const mk = () => {
      let mine: ((m: BudgetMessage) => void) | null = null;
      return new CallBudget({
        channel: {
          post: (m) => listeners.filter((l) => l !== mine).forEach((l) => l(m)),
          listen: (fn) => {
            mine = fn;
            listeners.push(fn);
            return () => undefined;
          },
        },
      });
    };
    const tab1 = mk();
    const tab2 = mk();
    for (let i = 0; i < 10; i++) tab1.record(i * MIN_GAP_MS);
    expect(tab2.used(30_000)).toBe(10);
    tab2.block(90_000);
    expect(tab1.nextAt(31_000)).toBeGreaterThanOrEqual(90_000);
  });

  it('429: tot bugetul membrului asteapta (si celalalt proiect)', async () => {
    const c = clock();
    const budget = new CallBudget();
    let fail = true;
    const startsA: number[] = [];
    const a = new CalculateScheduler<{ v: number }, string>({
      send: () => {
        startsA.push(c.now());
        if (fail) {
          fail = false;
          return Promise.reject({ status: 429, retryAfterSec: 20 });
        }
        return Promise.resolve('ok');
      },
      keyOf: (d) => JSON.stringify(d),
      onResult: () => undefined,
      budget,
      now: c.now,
      setTimer: c.setTimer,
      clearTimer: c.clearTimer,
    });
    const b = project(c, budget);
    a.request({ v: 1 });
    await c.flush();
    b.s.request({ v: 2 });
    await c.advance(19_000);
    expect(b.starts).toEqual([]);
    await c.advance(2_000);
    expect(b.starts.length + startsA.length).toBeGreaterThanOrEqual(2);
    expect(Math.min(...b.starts)).toBeGreaterThanOrEqual(20_000);
    // asteptarea e anuntata (interfata arata „pret nou in N s”)
    expect(b.waits.some((w) => w !== null && w >= 20_000)).toBe(true);
  });

  it('eroare trecatoare (retea, 5xx): reincercare singura cu pauza dubla, cel mult de RETRY_MAX_ATTEMPTS ori; 400 nu se reincearca', async () => {
    const c = clock();
    const starts: number[] = [];
    const errors: boolean[] = [];
    const s = new CalculateScheduler<{ v: number }, string>({
      send: () => {
        starts.push(c.now());
        return Promise.reject(new TypeError('Failed to fetch'));
      },
      keyOf: (d) => JSON.stringify(d),
      onResult: () => undefined,
      onError: (_e, _d, info) => errors.push(info.retrying),
      budget: new CallBudget({ minGapMs: 0 }),
      now: c.now,
      setTimer: c.setTimer,
      clearTimer: c.clearTimer,
    });
    s.request({ v: 1 });
    await c.flush();
    await c.advance(10 * 60_000);
    expect(starts).toHaveLength(RETRY_MAX_ATTEMPTS + 1);
    expect(starts[1] - starts[0]).toBe(RETRY_BASE_MS);
    expect(starts[2] - starts[1]).toBe(2 * RETRY_BASE_MS);
    expect(errors).toEqual([...Array(RETRY_MAX_ATTEMPTS).fill(true), false]);

    const c2 = clock();
    const p = project(c2, new CallBudget());
    const bad = new CalculateScheduler<{ v: number }, string>({
      send: () => Promise.reject({ status: 400 }),
      onResult: () => undefined,
      onError: (e, _d, info) => p.errors.push({ e, retrying: info.retrying }),
      now: c2.now,
      setTimer: c2.setTimer,
      clearTimer: c2.clearTimer,
    });
    bad.request({ v: 1 });
    await c2.flush();
    await c2.advance(60_000);
    expect(p.errors).toEqual([{ e: { status: 400 }, retrying: false }]);
  });

  it('invalidate: aceeasi ciorna se calculeaza din nou (catalog nou / zi noua)', async () => {
    const c = clock();
    const p = project(c, new CallBudget());
    p.s.request({ v: 1 });
    await c.advance(MIN_GAP_MS);
    p.s.request({ v: 1 });
    await c.advance(MIN_GAP_MS);
    expect(p.starts).toHaveLength(1);
    p.s.invalidate();
    p.s.request({ v: 1 });
    await c.advance(MIN_GAP_MS);
    expect(p.starts).toHaveLength(2);
  });
});

/* ------------------------------ runda 2 (G8, bugetul peste reincarcare) ------------------------------ */
describe('runda 2 — programatorul eliberat si bugetul pastrat', () => {
  it('G8: proiectul inchis nu mai trimite calculul care astepta (bugetul e al proiectului deschis acum)', async () => {
    const c = clock();
    const budget = new CallBudget();
    const a = project(c, budget);
    const b = project(c, budget);
    a.s.request({ v: 1 });
    await c.flush();
    // a doua ciorna a lui A asteapta pauza minima; utilizatorul trece pe proiectul B
    a.s.request({ v: 2 });
    a.s.release();
    b.s.request({ v: 10 });
    await c.advance(MIN_GAP_MS * 3);
    expect(a.starts).toHaveLength(1);
    expect(b.starts).toHaveLength(1);
    // B nu a asteptat dupa randul lui A
    expect(b.starts[0]).toBeLessThanOrEqual(MIN_GAP_MS);
  });

  it('G8: un 429 primit dupa inchidere nu repune calculul; asteptarea dupa 429 ramane a membrului', async () => {
    const c = clock();
    const budget = new CallBudget();
    const starts: number[] = [];
    let reject: (e: unknown) => void = () => undefined;
    const a = new CalculateScheduler<{ v: number }, string>({
      send: () => {
        starts.push(c.now());
        return new Promise<string>((_r, rej) => (reject = rej));
      },
      keyOf: (d) => JSON.stringify(d),
      onResult: () => undefined,
      budget,
      now: c.now,
      setTimer: c.setTimer,
      clearTimer: c.clearTimer,
    });
    a.request({ v: 1 });
    await c.flush();
    a.release();
    reject({ status: 429, retryAfterSec: 20 });
    await c.flush();
    await c.advance(60_000);
    expect(starts).toHaveLength(1);
    expect(budget.nextAt(1_000)).toBeGreaterThanOrEqual(20_000);
    // intoarcerea pe proiect: aceeasi ciorna pleaca din nou (dupa asteptare)
    a.bind({ onResult: () => undefined });
    a.request({ v: 1 });
    await c.advance(MIN_GAP_MS);
    expect(starts).toHaveLength(2);
  });

  it('montarea dubla din StrictMode (release + bind + aceeasi ciorna) nu pierde calculul care astepta', async () => {
    const c = clock();
    const p = project(c, new CallBudget());
    p.s.request({ v: 1 });
    await c.flush();
    p.s.request({ v: 2 });
    p.s.release();
    p.s.bind({ onResult: () => undefined });
    p.s.request({ v: 2 });
    await c.advance(MIN_GAP_MS);
    expect(p.starts).toHaveLength(2);
  });

  it('bugetul pastrat (reincarcarea filei): pornirile din ultimul minut si asteptarea dupa 429 se reiau', () => {
    let stored: { starts: number[]; blockedUntil: number } | null = null;
    const store = { load: () => stored, save: (s: { starts: number[]; blockedUntil: number }) => (stored = s) };
    let t = 0;
    const before = new CallBudget({ store, now: () => t });
    for (let i = 0; i < 12; i++) before.record(i * MIN_GAP_MS);
    before.block(90_000);
    // fila se reincarca la 40 s: bugetul nou porneste din ce s-a pastrat, nu de la zero
    t = 40_000;
    const after = new CallBudget({ store, now: () => t });
    expect(after.used(40_000)).toBe(12);
    expect(after.nextAt(40_000)).toBeGreaterThanOrEqual(90_000);
    // pornirile mai vechi de un minut se uita
    t = 200_000;
    const later = new CallBudget({ store, now: () => t });
    expect(later.used(200_000)).toBe(0);
  });
});

// etapa 2a, docs/19 „Probleme cunoscute dupa OR-4, punctul 1”, 4 (persisted-budget-future-timestamps-survive-reload)
describe('etapa 2a — bugetul pastrat dupa corectura ceasului', () => {
  it('ceasul era cu 15 minute inainte: dupa corectura si reincarcare, pornirile „din viitor” se uita, asteptarea se taie la MAX_BLOCK_MS', () => {
    let stored: { starts: number[]; blockedUntil: number } | null = null;
    const store = { load: () => stored, save: (s: { starts: number[]; blockedUntil: number }) => (stored = s) };
    const ahead = 15 * 60_000;
    let t = 1_000_000 + ahead;
    const before = new CallBudget({ store, now: () => t });
    for (let i = 0; i < 15; i++) before.record(t + i * MIN_GAP_MS);
    before.block(t + 15 * MIN_GAP_MS + 60_000);
    // ceasul corectat (15 minute inapoi), fila reincarcata
    t = 1_000_000;
    const after = new CallBudget({ store, now: () => t });
    expect(after.used(t)).toBe(0);
    expect(after.nextAt(t)).toBe(t + MAX_BLOCK_MS);
    // cu ceasul bun, un minut obisnuit de asteptare dupa 429 (fereastra limitelor de pe server) ramane intreg
    expect(MAX_BLOCK_MS).toBeGreaterThan(60_000);
    const fresh = new CallBudget({ now: () => t });
    fresh.block(t + 60_000);
    expect(fresh.nextAt(t)).toBe(t + 60_000);
  });

  it('runda 1 2a: ceasul dat inapoi in pauza unei reincercari: cererea pleaca tot in cel mult RETRY_MAX_MS', async () => {
    const c = clock();
    const starts: number[] = [];
    let fail = true;
    const s = new CalculateScheduler<{ v: number }, string>({
      send: () => {
        starts.push(c.now());
        if (!fail) return Promise.resolve('ok');
        fail = false;
        return Promise.reject(new TypeError('Failed to fetch'));
      },
      keyOf: (d) => JSON.stringify(d),
      onResult: () => undefined,
      onError: () => undefined,
      budget: new CallBudget({ minGapMs: 0 }),
      now: c.now,
      setTimer: c.setTimer,
      clearTimer: c.clearTimer,
    });
    s.request({ v: 1 });
    await c.flush();
    expect(starts).toHaveLength(1);
    c.shift(-10 * 60_000);
    await c.advance(RETRY_MAX_MS);
    expect(starts).toHaveLength(2);
  });

  it('cu fila deschisa: ceasul dat inapoi nu tine calculul pe loc', () => {
    let t = 2_000_000;
    const b = new CallBudget({ now: () => t });
    for (let i = 0; i < 15; i++) b.record(t + i * MIN_GAP_MS);
    t -= 10 * 60_000;
    expect(b.nextAt(t)).toBe(-Infinity);
  });
});

/* ------------------------------ PR-1: piscina de calcul pe server ------------------------------ */
describe('PR-1 — 503 de la piscina de calcul', () => {
  it('QUOTING_ENGINE_TIMEOUT nu se reia singur (acelasi calcul ar fi oprit din nou); QUOTING_ENGINE_BUSY se reia', async () => {
    for (const [code, retried] of [['QUOTING_ENGINE_TIMEOUT', false], ['QUOTING_ENGINE_BUSY', true]] as const) {
      const c = clock();
      const starts: number[] = [];
      const errors: { code: string; retrying: boolean }[] = [];
      const s = new CalculateScheduler<{ v: number }, string>({
        send: () => {
          starts.push(c.now());
          return Promise.reject({ status: 503, code });
        },
        onResult: () => undefined,
        onError: (e, _d, info) => errors.push({ code: (e as { code: string }).code, retrying: info.retrying }),
        now: c.now,
        setTimer: c.setTimer,
        clearTimer: c.clearTimer,
      });
      s.request({ v: 1 });
      await c.flush();
      await c.advance(60_000);
      expect(errors[0]).toEqual({ code, retrying: retried });
      expect(starts.length > 1).toBe(retried);
    }
  });
});
