// OR-4 — programarea calculului pe server (POST /quoting/projects/:id/calculate) pentru cine nu are QUOTING_COSTS_VIEW:
//  - fiecare cerere trimite ciorna INTREAGA (sau nimic, in modul doar citire: serverul calculeaza ciorna salvata);
//  - cel mult o cerere in zbor pe proiect;
//  - bugetul e al MEMBRULUI, nu al proiectului (CallBudget, comun tuturor proiectelor si tuturor taburilor lui): cel mult
//    BUDGET_PER_WINDOW (15) porniri in orice minut, sub limita serverului de 20 pe membru, cu cel putin MIN_GAP_MS intre
//    doua porniri; cand bugetul se apropie de capat, pauza creste treptat (ritm adaptiv), ca editarea obisnuita sa nu dea
//    niciodata de zid (429 → un minut fara pret);
//  - ultima ciorna castiga: un raspuns pentru o ciorna depasita nu se afiseaza, iar dupa el pleaca ciorna noua;
//  - la 429 se asteapta Retry-After (secunde) sau, fara antet, FALLBACK_429_MS — tot bugetul membrului asteapta;
//  - o eroare trecatoare (retea, 5xx) se reincearca singura, cu pauza dubla de fiecare data (cel mult RETRY_MAX_MS).
// Traieste in afara ciclului React (o instanta pe proiect), deci montarea dubla din StrictMode nu trimite de doua ori.

export const MIN_GAP_MS = 3_000;
export const FALLBACK_429_MS = 10_000;
export const BUDGET_PER_WINDOW = 15;
export const BUDGET_WINDOW_MS = 60_000;
export const RETRY_BASE_MS = 2_000;
export const RETRY_MAX_MS = 30_000;
export const RETRY_MAX_ATTEMPTS = 5;
// cand bugetul permite dar alt proiect al membrului asteapta de mai mult, acesta se uita din nou dupa atat
export const FAIR_RECHECK_MS = 50;
// dupa release() (componenta demontata), rezultatul pastrat se uita dupa atat: montarea dubla din StrictMode il
// reia imediat, o intoarcere mai tarziu pe pagina calculeaza din nou
export const RELEASE_MS = 1_000;
// etapa 2a (persisted-budget-future-timestamps-survive-reload): un ceas dat inapoi (corectura) lasa porniri „din viitor”
// in bugetul pastrat. Peste aceasta toleranta ele se arunca; o asteptare dupa 429 se taie la cel mult MAX_BLOCK_MS de acum
// (ferestrele limitelor de pe server au un minut, deci un Retry-After corect nu e atins; taiat, nu sters: un refuz lung
// neasteptat lasa cel mult o cerere la MAX_BLOCK_MS, nu una la 3 s)
export const CLOCK_SKEW_TOLERANCE_MS = 5_000;
export const MAX_BLOCK_MS = 120_000;

export interface SchedulerError {
  status?: number;
  retryAfterSec?: number;
  code?: string;
}

// PR-1: calculul oprit pe server (timp / memorie depasite) — acelasi calcul ar fi oprit din nou si ar tine un worker
// ocupat tot timpul maxim, deci nu se reia singur; doar „Reîncearcă” (sau urmatoarea editare)
export const NON_RETRYABLE_CODES: ReadonlySet<string> = new Set(['QUOTING_ENGINE_TIMEOUT']);

// eroare dupa care cererea se reia singura: fara raspuns (retea) sau eroare a serverului
export function isTransientError(e: unknown): boolean {
  const err = e as SchedulerError | null;
  if (typeof err?.code === 'string' && NON_RETRYABLE_CODES.has(err.code)) return false;
  const status = err?.status;
  return status === undefined || status === 0 || status === 408 || status >= 500;
}

/* ------------------------------ bugetul membrului ------------------------------ */
export type BudgetMessage = { type: 'start'; at: number } | { type: 'block'; until: number };
export interface BudgetChannel {
  post: (msg: BudgetMessage) => void;
  listen: (fn: (msg: BudgetMessage) => void) => () => void;
}
// pornirile si asteptarea dupa 429, pastrate peste o reincarcare a filei / o fila noua (doar momente, nimic altceva):
// BroadcastChannel spune doar ce se intampla dupa ce fila asculta (calculate-pacing-equals-throttle, rest b)
export interface BudgetStore {
  load: () => { starts: number[]; blockedUntil: number } | null;
  save: (state: { starts: number[]; blockedUntil: number }) => void;
}

export class CallBudget {
  private starts: number[] = [];
  private blockedUntil = -Infinity;
  // proiectele (programatoarele) din acest tab care asteapta bugetul, cu momentul de cand asteapta
  private readonly waiters = new Map<object, number>();
  private readonly unlisten: (() => void) | null;

  constructor(private readonly opts: { max?: number; windowMs?: number; minGapMs?: number; channel?: BudgetChannel | null; store?: BudgetStore | null; now?: () => number } = {}) {
    const saved = opts.store?.load();
    if (saved) {
      const now = (opts.now ?? Date.now)();
      const since = now - (opts.windowMs ?? BUDGET_WINDOW_MS);
      this.starts = saved.starts.filter((t) => Number.isFinite(t) && t > since).sort((a, b) => a - b);
      if (Number.isFinite(saved.blockedUntil)) this.blockedUntil = saved.blockedUntil;
      this.dropFuture(now);
    }
    // pornirile si asteptarile celorlalte taburi ale aceluiasi membru intra in acelasi buget
    this.unlisten =
      opts.channel?.listen((m) => {
        if (m.type === 'start') this.record(m.at, false);
        else this.block(m.until, false);
      }) ?? null;
  }

  private get max() {
    return this.opts.max ?? BUDGET_PER_WINDOW;
  }
  private get windowMs() {
    return this.opts.windowMs ?? BUDGET_WINDOW_MS;
  }
  private get minGap() {
    return this.opts.minGapMs ?? MIN_GAP_MS;
  }

  private prune(now: number) {
    while (this.starts.length && this.starts[0] <= now - this.windowMs) this.starts.shift();
  }

  // pornirile „din viitor” si asteptarea prea lunga (ceasul dat inapoi): la incarcare si la fiecare nextAt, deci si
  // cu fila deschisa ceasul corectat nu tine calculul pe loc minute intregi
  private dropFuture(now: number) {
    while (this.starts.length && this.starts[this.starts.length - 1] > now + CLOCK_SKEW_TOLERANCE_MS) this.starts.pop();
    if (this.blockedUntil > now + MAX_BLOCK_MS) this.blockedUntil = now + MAX_BLOCK_MS;
  }

  // pornirile din ultimul minut
  used(now: number): number {
    this.prune(now);
    return this.starts.length;
  }

  // momentul cel mai devreme la care poate porni urmatoarea cerere
  nextAt(now: number): number {
    this.dropFuture(now);
    this.prune(now);
    const n = this.starts.length;
    const last = n ? this.starts[n - 1] : -Infinity;
    let at = Math.max(last + this.minGap, this.blockedUntil);
    if (n >= this.max) {
      // bugetul e plin: cand iese din fereastra pornirea care face loc
      at = Math.max(at, this.starts[n - this.max] + this.windowMs);
    } else if (n >= this.max / 2) {
      // ritm adaptiv: ce a ramas din buget se imparte pe timpul pana iese din fereastra cea mai veche pornire
      const left = this.max - n;
      const windowLeft = this.starts[0] + this.windowMs - now;
      at = Math.max(at, last + Math.max(this.minGap, windowLeft / left));
    }
    return at;
  }

  // momentul la care `who` poate porni: bugetul, plus randul — dintre proiectele care asteapta, porneste cel care
  // asteapta de mai mult (altfel un proiect editat continuu ar lua tot bugetul celuilalt)
  slot(who: object, now: number): number {
    if (!this.waiters.has(who)) this.waiters.set(who, now);
    const at = this.nextAt(now);
    if (at > now) return at;
    let head: object | null = null;
    let since = Infinity;
    for (const [w, t] of this.waiters)
      if (t < since) {
        since = t;
        head = w;
      }
    return head === who ? now : now + FAIR_RECHECK_MS;
  }

  leave(who: object): void {
    this.waiters.delete(who);
  }

  record(at: number, broadcast = true): void {
    let i = this.starts.length;
    while (i > 0 && this.starts[i - 1] > at) i--;
    this.starts.splice(i, 0, at);
    if (broadcast) this.opts.channel?.post({ type: 'start', at });
    this.persist(at);
  }

  block(until: number, broadcast = true): void {
    if (until <= this.blockedUntil) return;
    this.blockedUntil = until;
    if (broadcast) this.opts.channel?.post({ type: 'block', until });
    this.persist(until);
  }

  private persist(now: number) {
    if (!this.opts.store) return;
    this.prune(Math.min(now, (this.opts.now ?? Date.now)()));
    this.opts.store.save({ starts: [...this.starts], blockedUntil: Number.isFinite(this.blockedUntil) ? this.blockedUntil : 0 });
  }

  dispose(): void {
    this.unlisten?.();
  }
}

/* ------------------------------ programatorul unui proiect ------------------------------ */
export interface SchedulerHandlers<D, R> {
  onResult: (result: R, draft: D | undefined) => void;
  // retrying: eroare trecatoare, cererea se reia singura la `retryAt`
  onError?: (error: unknown, draft: D | undefined, info: { retrying: boolean; retryAt: number | null }) => void;
  onBusy?: (busy: boolean) => void;
  // urmatoarea cerere asteapta bugetul pana la `until` (ms, ceasul `now`); null = nu se asteapta
  onWait?: (until: number | null) => void;
}

export interface SchedulerDeps<D, R> extends SchedulerHandlers<D, R> {
  send: (draft: D | undefined) => Promise<R>;
  // cheia unei ciorne: aceeasi ciorna ceruta din nou (ex. montarea dubla din StrictMode) nu mai pleaca
  keyOf?: (draft: D | undefined) => string;
  // bugetul membrului (comun proiectelor si taburilor); implicit unul propriu
  budget?: CallBudget;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export class CalculateScheduler<D, R> {
  private pending: { draft: D | undefined } | null = null;
  private inFlight = false;
  private retryAt = -Infinity;
  private attempt = 0;
  private timer: unknown = null;
  private disposed = false;
  private generation = 0;
  private lastKey: string | undefined;
  private lastResult: { key: string; result: R } | null = null;
  private releaseTimer: unknown = null;
  private waitingUntil: number | null = null;
  // componenta s-a demontat (release): nimic nu mai pleaca pana la bind
  private released = false;
  private handlers: SchedulerHandlers<D, R>;
  private readonly budget: CallBudget;
  private readonly now: () => number;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (handle: unknown) => void;

  constructor(private readonly deps: SchedulerDeps<D, R>) {
    this.now = deps.now ?? (() => Date.now());
    this.setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = deps.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
    this.budget = deps.budget ?? new CallBudget();
    this.handlers = { onResult: deps.onResult, onError: deps.onError, onBusy: deps.onBusy, onWait: deps.onWait };
  }

  // componenta montata din nou primeste rezultatele (instanta traieste mai mult decat componenta)
  bind(handlers: SchedulerHandlers<D, R>): void {
    if (this.releaseTimer !== null) this.clearTimer(this.releaseTimer);
    this.releaseTimer = null;
    this.released = false;
    this.handlers = handlers;
    handlers.onWait?.(this.waitingUntil);
  }

  // componenta s-a demontat: rezultatele nu mai au unde merge; dupa RELEASE_MS se uita rezultatul pastrat. Calculul care
  // inca astepta (pauza, buget, Retry-After) NU mai pleaca si nu mai tine randul: bugetul e comun cu proiectul deschis acum
  // (orphan-pending-after-release-consumes-shared-budget). Raman doar bugetul si asteptarea dupa 429 — sunt ale membrului.
  release(): void {
    this.released = true;
    this.handlers = { onResult: () => undefined };
    if (this.pending) {
      this.pending = null;
      // aceeasi ciorna ceruta din nou (montarea dubla din StrictMode, intoarcerea pe proiect) pleaca din nou
      this.lastKey = undefined;
    }
    if (this.timer !== null) this.clearTimer(this.timer);
    this.timer = null;
    this.budget.leave(this);
    this.waitingUntil = null;
    this.attempt = 0;
    this.retryAt = -Infinity;
    if (this.releaseTimer !== null) this.clearTimer(this.releaseTimer);
    this.releaseTimer = this.setTimer(() => {
      this.releaseTimer = null;
      this.lastResult = null;
      this.lastKey = undefined;
    }, RELEASE_MS);
  }

  // datele din spatele calculului s-au schimbat (catalog nou, zi noua): aceeasi ciorna se calculeaza din nou
  invalidate(): void {
    this.lastKey = undefined;
    this.lastResult = null;
  }

  // cere un calcul pentru ciorna data (undefined = ciorna salvata, in modul doar citire)
  request(draft: D | undefined): void {
    if (this.disposed) return;
    const key = this.deps.keyOf?.(draft);
    // aceeasi ciorna ca ultima ceruta: nu mai pleaca o data — rezultatul vine (in zbor / in asteptare) sau e deja aici
    if (key !== undefined && key === this.lastKey) {
      if (!this.inFlight && !this.pending && this.lastResult && this.lastResult.key === key) this.handlers.onResult(this.lastResult.result, draft);
      return;
    }
    this.lastKey = key;
    this.pending = { draft };
    this.generation += 1;
    // o ciorna noua nu mai asteapta pauza reincercarii celei vechi (bugetul ramane)
    this.attempt = 0;
    this.retryAt = -Infinity;
    this.handlers.onBusy?.(true);
    this.pump();
  }

  dispose(): void {
    this.disposed = true;
    this.pending = null;
    this.budget.leave(this);
    this.lastResult = null;
    if (this.releaseTimer !== null) this.clearTimer(this.releaseTimer);
    this.releaseTimer = null;
    if (this.timer !== null) this.clearTimer(this.timer);
    this.timer = null;
  }

  private setWaiting(until: number | null) {
    if (this.waitingUntil === until) return;
    this.waitingUntil = until;
    this.handlers.onWait?.(until);
  }

  private pump(): void {
    if (this.disposed || this.inFlight || !this.pending) return;
    const now = this.now();
    // runda 1 2a (scheduler-retryat-clock-back): ceasul dat inapoi in pauza unei reincercari nu o lungeste peste
    // RETRY_MAX_MS (momentul e din ceasul de perete, temporizatorul nu): reincercarea pleaca acum
    if (this.retryAt > now + RETRY_MAX_MS) this.retryAt = now;
    // in pauza unei reincercari proiectul nu tine randul la buget
    let at: number;
    if (this.retryAt > now) {
      this.budget.leave(this);
      at = this.retryAt;
    } else at = this.budget.slot(this, now);
    if (at > now) {
      // momentul se recalculeaza cand expira temporizatorul: alt proiect / alt tab poate fi pornit intre timp
      if (this.timer !== null) this.clearTimer(this.timer);
      this.timer = this.setTimer(() => {
        this.timer = null;
        this.pump();
      }, at - now);
      this.setWaiting(at);
      return;
    }
    this.setWaiting(null);
    const { draft } = this.pending;
    const gen = this.generation;
    this.pending = null;
    this.inFlight = true;
    this.budget.leave(this);
    this.budget.record(now);
    this.deps
      .send(draft)
      .then((result) => {
        this.attempt = 0;
        this.retryAt = -Infinity;
        // raspuns pentru o ciorna depasita: nu se afiseaza (pleaca ciorna noua)
        if (!this.disposed && gen === this.generation) {
          const key = this.deps.keyOf?.(draft);
          this.lastResult = key === undefined ? null : { key, result };
          this.handlers.onResult(result, draft);
        }
      })
      .catch((error: unknown) => {
        const e = error as SchedulerError;
        if (e && e.status === 429) {
          const sec = Number(e.retryAfterSec);
          this.budget.block(this.now() + (Number.isFinite(sec) && sec > 0 ? sec * 1000 : FALLBACK_429_MS));
          // ciorna refuzata se reia dupa asteptare, daca nu a venit una mai noua (nu si dupa demontare)
          if (this.released) this.lastKey = undefined;
          else if (!this.pending) this.pending = { draft };
          return;
        }
        if (this.disposed || gen !== this.generation) return;
        if (this.released) {
          this.lastKey = undefined;
          return;
        }
        if (isTransientError(error) && this.attempt < RETRY_MAX_ATTEMPTS) {
          this.attempt += 1;
          this.retryAt = this.now() + Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** (this.attempt - 1));
          if (!this.pending) this.pending = { draft };
          this.handlers.onError?.(error, draft, { retrying: true, retryAt: this.retryAt });
          return;
        }
        // dupa o eroare definitiva, aceeasi ciorna se poate cere din nou (reincercare manuala / editarea urmatoare)
        this.attempt = 0;
        this.retryAt = -Infinity;
        this.lastKey = undefined;
        this.handlers.onError?.(error, draft, { retrying: false, retryAt: null });
      })
      .finally(() => {
        this.inFlight = false;
        if (!this.pending) this.handlers.onBusy?.(false);
        this.pump();
      });
  }
}

/* ------------------------------ bugetul comun al membrului ------------------------------ */
const budgets = new Map<string, CallBudget>();

function broadcastChannelFor(userId: string): BudgetChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  try {
    const ch = new BroadcastChannel(`mm-quoting-calc:${userId}`);
    return {
      post: (msg) => {
        try {
          ch.postMessage(msg);
        } catch {
          // canal inchis: bugetul ramane al tabului
        }
      },
      listen: (fn) => {
        const on = (ev: MessageEvent) => {
          const m = ev.data as BudgetMessage | null;
          if (m && m.type === 'start' && typeof m.at === 'number') fn(m);
          else if (m && m.type === 'block' && typeof m.until === 'number') fn(m);
        };
        ch.addEventListener('message', on);
        return () => {
          ch.removeEventListener('message', on);
          ch.close();
        };
      },
    };
  } catch {
    return null;
  }
}

export const BUDGET_STORE_PREFIX = 'mm-quoting-calc:';
function localStoreFor(userId: string): BudgetStore | null {
  if (typeof localStorage === 'undefined') return null;
  const key = BUDGET_STORE_PREFIX + userId;
  return {
    load: () => {
      try {
        const v = JSON.parse(localStorage.getItem(key) ?? 'null') as { starts?: unknown; blockedUntil?: unknown } | null;
        if (!v || !Array.isArray(v.starts)) return null;
        return { starts: v.starts.filter((x): x is number => typeof x === 'number'), blockedUntil: typeof v.blockedUntil === 'number' ? v.blockedUntil : 0 };
      } catch {
        return null;
      }
    },
    save: (state) => {
      try {
        localStorage.setItem(key, JSON.stringify(state));
      } catch {
        // stocare indisponibila: bugetul ramane al filei
      }
    },
  };
}

// un singur buget pe membru in pagina, legat de celelalte taburi ale lui prin BroadcastChannel si pastrat peste o
// reincarcare (localStorage, doar momentele pornirilor)
export function budgetFor(userId: string): CallBudget {
  let b = budgets.get(userId);
  if (!b) {
    b = new CallBudget({ channel: broadcastChannelFor(userId), store: localStoreFor(userId) });
    budgets.set(userId, b);
  }
  return b;
}

// la deconectare: bugetele din memorie si urmele lor din stocare
export function disposeBudgets(): void {
  for (const b of budgets.values()) b.dispose();
  budgets.clear();
  try {
    if (typeof localStorage === 'undefined') return;
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(BUDGET_STORE_PREFIX)) keys.push(k);
    }
    keys.forEach((k) => localStorage.removeItem(k));
  } catch {
    // stocare indisponibila
  }
}
