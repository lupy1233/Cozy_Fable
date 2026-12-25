import { Worker } from 'node:worker_threads';
import { PricingInputError, type PricingErrorCode } from '@marketplace/pricing';
import type { DraftJob } from '@marketplace/pricing/dist/compute/draft-compute';
import type { EngineWorkerError } from '@marketplace/pricing/dist/compute/engine-worker';

/* PR-1 (docs/20 §PR-1; docs/19 „Probleme cunoscute dupa OR-3” punctul 3) — piscina de calcul.
   Motorul (pret, debitare + nesting, necesar, geometrie, oracolul migrarii) ruleaza in worker_threads, nu in bucla de
   evenimente a serverului: un calcul greu nu mai tine pe loc cererile celorlalte firme.
   - cel mult `workers` lucrari odata; restul asteapta intr-o coada de cel mult `queueMax` de fiecare fel (plina → EngineBusyError);
   - o cheie (firma) are cel mult `perKeyMax` lucrari in coada + in lucru (peste → EngineBusyError);
   - un worker liber ia lucrarea firmei cu cele mai putine lucrari in lucru (la egalitate, cea mai veche): o firma cu
     multe calcule grele nu tine pe loc o alta firma care asteapta (aceasta porneste la primul worker eliberat);
   - docs/23: calculele de productie (modelul gaurit, fisele) sunt cele mai lungi, deci nu tin preturile pe loc:
     cel mult `workers - 1` ruleaza odata (un worker ramane mereu pentru preturi, cand sunt cel putin doi); la un loc liber
     trec intai preturile care asteapta; limitele (coada, firma) se numara separat, deci o coada plina de productii nu refuza
     un pret. O productie care a asteptat o treime din timpul ei trece in fata, dar un pret asteapta cel mult dupa una;
   - timpul maxim se numara de la intrarea in coada: o lucrare care a asteptat prea mult nu mai porneste
     (EngineBusyError); una care ruleaza peste timp e oprita (worker.terminate) si workerul se reporneste. Daca a
     rulat cel putin jumatate din timp, calculul insusi e prea greu (EngineTimeoutError 'TIME'); altfel a asteptat
     mai mult decat a rulat, deci e un server ocupat (EngineBusyError 'WAITED_TOO_LONG', se poate reincerca).
   - memoria depasita (resourceLimits) → EngineTimeoutError 'MEMORY' (proiect prea mare); un worker cazut din alt
     motiv sau care nu poate porni → EngineBusyError 'WORKER_LOST' (se poate reincerca); locul primeste un worker nou.
   Clasa simpla, fara Nest: o folosesc si providerul (QuotingEngineService) si scriptul de migrare. */

export type EngineBusyReason = 'QUEUE_FULL' | 'KEY_LIMIT' | 'WAITED_TOO_LONG' | 'WORKER_LOST' | 'CLOSED';
export type EngineTimeoutReason = 'TIME' | 'MEMORY';

export class EngineBusyError extends Error {
  constructor(readonly reason: EngineBusyReason) {
    super(`the calculation server is busy (${reason})`);
    this.name = 'EngineBusyError';
  }
}
export class EngineTimeoutError extends Error {
  constructor(readonly reason: EngineTimeoutReason, readonly limitMs: number) {
    super(`the calculation was stopped (${reason})`);
    this.name = 'EngineTimeoutError';
  }
}
export const isEngineUnavailable = (e: unknown): e is EngineBusyError | EngineTimeoutError => e instanceof EngineBusyError || e instanceof EngineTimeoutError;

export interface EnginePoolOptions {
  workers: number;
  timeoutMs: number;
  queueMax: number;
  perKeyMax: number;
  maxHeapMb: number;
  /** doar pentru teste: alt fisier de worker (ex. unul care tine procesorul ocupat) */
  workerPath?: string;
}
export interface EngineRunOptions {
  /** cheia pentru limita pe firma (lipsa = fara limita pe cheie) */
  key?: string;
  /** un timp mai scurt decat cel din configuratie (niciodata mai lung) */
  timeoutMs?: number;
}

interface Task {
  id: number;
  job: DraftJob;
  key: string | undefined;
  limitMs: number;
  resolve: (v: unknown) => void;
  reject: (e: unknown) => void;
  timer: NodeJS.Timeout | null;
  slot: Slot | null;
  queuedAt: number;
  startedAt: number;
  /** un pret care a asteptat deja dupa o productie: nicio alta nu ii mai trece in fata */
  waitedForLong: boolean;
  done: boolean;
}
interface Slot {
  worker: Worker | null;
  task: Task | null;
}
type WorkerReply = { id: number; ok: true; value: unknown } | { id: number; ok: false; error: EngineWorkerError };

const LONG_JOBS: ReadonlySet<DraftJob['kind']> = new Set<DraftJob['kind']>(['production', 'productionDocument']);
const isLong = (t: { job: DraftJob }): boolean => LONG_JOBS.has(t.job.kind);
/** dupa a cata parte din timpul ei maxim o productie care asteapta trece in fata preturilor (ii ramane timp sa ruleze) */
const LONG_TURN_AFTER = 1 / 3;

const countKey = (key: string, long: boolean): string => `${long ? 'productie' : 'pret'}:${key}`;

export const DEFAULT_ENGINE_WORKER_PATH = require.resolve('@marketplace/pricing/dist/compute/engine-worker.js');

export class EnginePool {
  private readonly slots: Slot[];
  private readonly queue: Task[] = [];
  private readonly perKey = new Map<string, number>();
  private nextId = 1;
  private closed = false;
  private readonly workerPath: string;

  constructor(private readonly opts: EnginePoolOptions) {
    this.slots = Array.from({ length: Math.max(1, Math.floor(opts.workers)) }, () => ({ worker: null, task: null }));
    this.workerPath = opts.workerPath ?? DEFAULT_ENGINE_WORKER_PATH;
  }

  get settings(): Readonly<EnginePoolOptions> {
    return this.opts;
  }

  /** starea de acum (teste, jurnal) */
  stats() {
    return { workers: this.slots.filter((s) => s.worker).length, running: this.slots.filter((s) => s.task).length, queued: this.queue.length };
  }

  run<T = unknown>(job: DraftJob, options: EngineRunOptions = {}): Promise<T> {
    if (this.closed) return Promise.reject(new EngineBusyError('CLOSED'));
    const long = LONG_JOBS.has(job.kind);
    // productiile si preturile au fiecare limitele lor, pe firma si pe coada
    const key = options.key === undefined ? undefined : countKey(options.key, long);
    if (key !== undefined && (this.perKey.get(key) ?? 0) >= this.opts.perKeyMax) return Promise.reject(new EngineBusyError('KEY_LIMIT'));
    const idle = this.slots.some((s) => !s.task);
    const running = this.runningLong();
    const startsNow = idle && (!long || running < this.longMax);
    if (!startsNow && this.queue.filter((t) => isLong(t) === long).length >= this.opts.queueMax) return Promise.reject(new EngineBusyError('QUEUE_FULL'));
    const limitMs = Math.min(this.opts.timeoutMs, options.timeoutMs ?? Infinity);
    return new Promise<T>((resolve, reject) => {
      const task: Task = {
        id: this.nextId++, job, key: options.key, limitMs, resolve: resolve as (v: unknown) => void, reject, timer: null, slot: null,
        queuedAt: Date.now(), startedAt: 0, waitedForLong: running > 0, done: false,
      };
      if (key !== undefined) this.perKey.set(key, (this.perKey.get(key) ?? 0) + 1);
      task.timer = setTimeout(() => this.expire(task), limitMs);
      this.queue.push(task);
      this.pump();
    });
  }

  /** opreste workerii; lucrarile din coada si cele in lucru primesc EngineBusyError('CLOSED') */
  async close(): Promise<void> {
    this.closed = true;
    for (const t of this.queue.splice(0)) this.finish(t, new EngineBusyError('CLOSED'));
    const exits: Promise<unknown>[] = [];
    for (const s of this.slots) {
      const task = s.task;
      s.task = null;
      if (task) {
        task.slot = null;
        this.finish(task, new EngineBusyError('CLOSED'));
      }
      if (s.worker) exits.push(s.worker.terminate());
      s.worker = null;
    }
    await Promise.allSettled(exits);
  }

  private pump() {
    for (const slot of this.slots) {
      // un loc al carui worker nu poate porni termina lucrarea (WORKER_LOST) si incearca urmatoarea, fara asteptare
      while (!this.closed && this.queue.length && !slot.task) {
        const next = this.nextIndex();
        if (next < 0) return;
        this.start(slot, this.queue.splice(next, 1)[0]);
      }
      if (this.closed || !this.queue.length) return;
    }
  }

  private get longMax(): number {
    return Math.max(1, this.slots.length - 1);
  }
  private runningLong(): number {
    return this.slots.filter((s) => s.task && isLong(s.task)).length;
  }

  /** Lucrarea care porneste acum: intai felul (preturile inaintea productiilor), apoi echitatea intre firme: cheia cu cele mai
      putine lucrari in lucru; la egalitate, cea mai veche. -1 = asteapta doar productii, iar locurile lor sunt ocupate */
  private nextIndex(): number {
    const running = new Map<string | undefined, number>();
    for (const s of this.slots) if (s.task) running.set(s.task.key, (running.get(s.task.key) ?? 0) + 1);
    const shorts = this.queue.filter((t) => !isLong(t));
    const now = Date.now();
    const waited = (t: Task) => now - t.queuedAt >= t.limitMs * LONG_TURN_AFTER;
    let may: (t: Task) => boolean;
    if (this.runningLong() >= this.longMax) may = (t) => !isLong(t);
    else if (!shorts.length) may = () => true;
    else if (shorts.some((t) => t.waitedForLong) || !this.queue.some((t) => isLong(t) && waited(t))) may = (t) => !isLong(t);
    else {
      // randul unei productii care a asteptat destul; preturile peste care trece nu mai asteapta dupa alta
      may = (t) => isLong(t) && waited(t);
      for (const t of shorts) t.waitedForLong = true;
    }
    let best = -1;
    let bestRunning = Infinity;
    for (let i = 0; i < this.queue.length; i++) {
      if (!may(this.queue[i])) continue;
      const n = running.get(this.queue[i].key) ?? 0;
      if (n < bestRunning) {
        best = i;
        bestRunning = n;
        if (n === 0) break;
      }
    }
    return best;
  }

  private start(slot: Slot, task: Task) {
    let worker: Worker;
    try {
      worker = slot.worker ?? this.spawn(slot);
    } catch {
      // firul nu poate porni acum (resurse epuizate): lucrarea primeste 503, serverul nu cade
      this.finish(task, new EngineBusyError('WORKER_LOST'));
      return;
    }
    task.startedAt = Date.now();
    slot.task = task;
    task.slot = slot;
    worker.ref();
    try {
      worker.postMessage({ id: task.id, job: task.job });
    } catch (e) {
      // datele nu se pot clona (o eroare de program, nu de calcul): lucrarea pica, workerul ramane
      slot.task = null;
      task.slot = null;
      worker.unref();
      this.finish(task, e);
      this.pump();
    }
  }

  private spawn(slot: Slot): Worker {
    const worker = new Worker(this.workerPath, { resourceLimits: { maxOldGenerationSizeMb: this.opts.maxHeapMb } });
    slot.worker = worker;
    worker.unref();
    // pornirea firului (incarcarea motorului) nu se numara in timpul lucrarii: doar la timp depasit se compara cu limita
    worker.once('online', () => {
      if (slot.worker === worker && slot.task) slot.task.startedAt = Date.now();
    });
    worker.on('message', (msg: WorkerReply) => {
      if (slot.worker !== worker) return;
      const task = slot.task;
      if (!task || task.id !== msg.id) return;
      slot.task = null;
      task.slot = null;
      worker.unref();
      this.finish(task, msg.ok ? undefined : rebuildError(msg.error), msg.ok ? msg.value : undefined);
      this.pump();
    });
    worker.on('error', (err: Error & { code?: string }) => this.lose(slot, worker, err.code === 'ERR_WORKER_OUT_OF_MEMORY'));
    worker.on('exit', () => this.lose(slot, worker, false));
    return worker;
  }

  /** workerul nu mai e bun (cazut, memorie depasita): lucrarea lui pica, locul primeste un worker nou la nevoie */
  private lose(slot: Slot, worker: Worker, outOfMemory: boolean) {
    if (slot.worker !== worker) return;
    slot.worker = null;
    const task = slot.task;
    slot.task = null;
    if (task) {
      task.slot = null;
      this.finish(task, outOfMemory ? new EngineTimeoutError('MEMORY', task.limitMs) : new EngineBusyError('WORKER_LOST'));
    }
    void worker.terminate().catch(() => undefined);
    this.pump();
  }

  private expire(task: Task) {
    task.timer = null;
    if (task.done) return;
    const slot = task.slot;
    if (!slot) {
      // inca in coada: nu mai porneste
      const i = this.queue.indexOf(task);
      if (i >= 0) this.queue.splice(i, 1);
      this.finish(task, new EngineBusyError('WAITED_TOO_LONG'));
      return;
    }
    // in lucru: calculul se opreste (workerul se termina), locul primeste un worker nou la urmatoarea lucrare
    const worker = slot.worker;
    slot.worker = null;
    slot.task = null;
    task.slot = null;
    if (worker) void worker.terminate().catch(() => undefined);
    const ranMs = Date.now() - task.startedAt;
    this.finish(task, ranMs * 2 >= task.limitMs ? new EngineTimeoutError('TIME', task.limitMs) : new EngineBusyError('WAITED_TOO_LONG'));
    this.pump();
  }

  private finish(task: Task, error: unknown, value?: unknown) {
    if (task.done) return;
    task.done = true;
    if (task.timer) clearTimeout(task.timer);
    task.timer = null;
    if (task.key !== undefined) {
      const key = countKey(task.key, isLong(task));
      const n = (this.perKey.get(key) ?? 1) - 1;
      if (n > 0) this.perKey.set(key, n);
      else this.perKey.delete(key);
    }
    if (error !== undefined) task.reject(error);
    else task.resolve(value);
  }
}

function rebuildError(e: EngineWorkerError): Error {
  if (e.name === 'PricingInputError' && e.code) return new PricingInputError(e.code as PricingErrorCode, e.message);
  const err = new Error(e.message);
  err.name = e.name;
  return err;
}
