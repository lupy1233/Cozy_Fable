// OR-4 — salvarea automata a ciornei unui proiect, in afara ciclului React (o instanta pe membru + proiect, ca
// CalculateScheduler). Instanta tine ciorna locala (ultima editare), revizia stiuta de server si salvarea in zbor, deci
// traieste mai mult decat componenta: o editare facuta in timpul unui PUT, o revenire la valoarea veche in timpul lui,
// iesirea din pagina cu o salvare in zbor sau intoarcerea pe proiect nu pierd si nu intorc nimic inapoi.
//  - PUT cu If-Match = revizia, la AUTOSAVE_DELAY_MS dupa ultima editare; cel mult unul in zbor;
//  - dupa raspuns: daca ciorna s-a schimbat intre timp (editare SAU revenire), urmatorul PUT pleaca tot la
//    AUTOSAVE_DELAY_MS (editarea continua nu trimite PUT dupa PUT); o iesire (flush) ceruta in timpul zborului il trimite
//    imediat dupa raspuns;
//  - 409 → conflict (altcineva a salvat): nu se mai trimite nimic pana la reincarcare; editarile raman in instanta;
//  - 403 doar citire (abonamentul a expirat) → readonly: nu se mai trimite, editarile raman; se reia cand modul se
//    citeste din nou FULL (resume) sau interfata iese din doar citire (setReadOnly(false));
//  - 404 cu QUOTING_PROJECT_NOT_FOUND → proiectul nu mai exista (sters, fara restaurare): eroare fara reincercare,
//    instanta e „pierduta” (nu mai cere confirmare). Orice alt 404 (contul scos din firma si readaugat, un 404 al
//    infrastructurii) e o eroare obisnuita fara reincercare singura: „Reincearca” merge, editarile raman de salvat;
//  - eroare trecatoare (retea, 5xx, 429) → reincercare singura, cu pauza dubla (RETRY_BASE_MS … RETRY_MAX_MS);
//  - 400 si celelalte → eroare cu motivul, fara reincercare singura (butonul „Reincearca”); o editare facuta in timpul
//    PUT-ului respins pleaca la AUTOSAVE_DELAY_MS (corectura nu asteapta urmatoarea editare).

export type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error' | 'conflict' | 'readonly';
export const AUTOSAVE_DELAY_MS = 1_500;
// keepalive: browserele refuza un corp mai mare de 64 KB; o marja pentru antete (peste, ramane avertizarea la inchidere)
export const KEEPALIVE_MAX_BYTES = 60_000;
export const SAVE_RETRY_BASE_MS = 2_000;
export const SAVE_RETRY_MAX_MS = 60_000;

export interface SaveResult {
  draftRevision: number;
  updatedAt?: string;
}

interface ErrorLike {
  status?: number;
  code?: string;
  details?: unknown;
  retryAfterSec?: number;
}

// 403 al garzii de abonament (D-OR-12): expirat → doar citire; fara plan → fara acces
export function isAccessRefusal(e: unknown): boolean {
  const x = e as ErrorLike | null;
  return !!x && x.status === 403 && (x.code === 'SUBSCRIPTION_INACTIVE' || x.code === 'PLAN_FEATURE_REQUIRED');
}

function isTransientSaveError(e: unknown): boolean {
  const status = (e as ErrorLike | null)?.status;
  return status === undefined || status === 0 || status === 408 || status === 429 || status >= 500;
}

export interface SaverSnapshot {
  state: SaveState;
  error: unknown;
  // reincercarea singura (ms, ceasul `now`), daca e programata
  retryAt: number | null;
  // o ciorna se tine local si nu e (inca) pe server
  unsaved: boolean;
  version: number;
}

export interface DraftSaverDeps<D> {
  send: (draft: D, revision: number, opts: { keepalive: boolean }) => Promise<SaveResult>;
  keyOf: (d: D) => string;
  onSaved?: (draft: D, result: SaveResult) => void;
  // 403 de abonament: interfata reciteste modul (doar citire / fara acces)
  onAccessRefused?: (error: unknown) => void;
  // runda 3 (R3-2): sesiunea browserului e tot a membrului care a facut editarile? Nu → nimic nu pleaca (registrul uita
  // instanta). Lipsa = fara verificare
  isOwnerSession?: () => boolean;
  byteLength?: (s: string) => number;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

const utf8Length = (s: string): number => (typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(s).length : s.length * 3);

export class DraftSaver<D> {
  private revision: number | null = null;
  private savedKey = '';
  private saved: D | undefined;
  private latest: D | undefined;
  private latestKey = '';
  private inFlight: Promise<void> | null = null;
  private timer: unknown = null;
  private retryTimer: unknown = null;
  private attempt = 0;
  private state: SaveState = 'idle';
  private error: unknown = null;
  private retryAt: number | null = null;
  private disposed = false;
  private gone = false;
  // doar citire ceruta de interfata (modul din /quoting/access), separat de un 403 primit la salvare
  private readOnlyByAccess = false;
  // refuzuri 403 la rand: reluarea dupa o citire FULL asteapta din ce in ce mai mult (fara bucla PUT → 403 → PUT)
  private refusals = 0;
  // iesire (flush) ceruta in timpul unui PUT: urmatorul pleaca imediat dupa raspuns
  private flushAfter: { keepalive: boolean } | null = null;
  private version = 0;
  private snap: SaverSnapshot;
  private readonly listeners = new Set<() => void>();
  private readonly now: () => number;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (handle: unknown) => void;

  constructor(private readonly deps: DraftSaverDeps<D>) {
    this.now = deps.now ?? (() => Date.now());
    this.setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = deps.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
    this.snap = this.makeSnapshot();
  }

  /* ---------- citire ---------- */
  get loaded(): boolean {
    return this.revision !== null;
  }
  get knownRevision(): number | null {
    return this.revision;
  }
  // proiectul nu mai exista (PUT → 404): editarile nu mai au unde merge
  get isGone(): boolean {
    return this.gone;
  }
  // o componenta afiseaza instanta (abonata la ea)
  get isMounted(): boolean {
    return this.listeners.size > 0;
  }
  get currentState(): SaveState {
    return this.state;
  }
  current(): D | undefined {
    return this.latest;
  }
  // ultima ciorna stiuta pe server (pentru numararea editarilor nesalvate)
  savedDraft(): D | undefined {
    return this.saved;
  }
  // ceva ce serverul nu are (editare nesalvata) sau o salvare in zbor
  hasUnsaved(): boolean {
    return this.inFlight !== null || (this.revision !== null && this.latestKey !== this.savedKey);
  }
  // editari care se pot pierde la inchiderea filei / deconectare: nu cele ale unui proiect sters, nici ale unui conflict
  // lasat in urma (pagina inchisa: nu se mai pot salva fara reincarcare, care le renunta oricum)
  atRisk(): boolean {
    if (this.disposed || this.gone || !this.hasUnsaved()) return false;
    return this.state !== 'conflict' || this.isMounted;
  }
  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getSnapshot = (): SaverSnapshot => this.snap;

  /* ---------- comenzi ---------- */
  // proiectul proaspat de la server; se cheama doar cand instanta nu are nimic nesalvat. Doar citire ramane doar citire
  // (altfel o incarcare dupa setReadOnly(true) ar porni din nou salvarile)
  load(draft: D, revision: number): void {
    if (this.disposed) return;
    this.cancelTimers();
    this.revision = revision;
    this.latest = draft;
    this.saved = draft;
    this.latestKey = this.savedKey = this.deps.keyOf(draft);
    this.attempt = 0;
    this.error = null;
    this.retryAt = null;
    this.gone = false;
    this.flushAfter = null;
    this.state = this.state === 'readonly' ? 'readonly' : 'idle';
    this.emit();
  }

  edit(draft: D): void {
    if (this.disposed) return;
    this.latest = draft;
    this.latestKey = this.deps.keyOf(draft);
    if (this.revision === null || this.state === 'conflict' || this.state === 'readonly' || this.gone) {
      this.emit();
      return;
    }
    // salvarea in zbor se termina, apoi pleaca ultima ciorna (vezi start)
    if (this.inFlight) {
      this.emit();
      return;
    }
    if (this.latestKey === this.savedKey) {
      if (this.timer !== null) this.clearTimer(this.timer);
      this.timer = null;
      this.cancelRetry();
      this.error = null;
      this.state = 'saved';
      this.emit();
      return;
    }
    // o reincercare programata trimite ea ultima ciorna
    if (this.retryTimer === null) {
      if (this.state !== 'error') this.state = 'dirty';
      this.schedule(AUTOSAVE_DELAY_MS);
    }
    this.emit();
  }

  // salveaza acum (iesirea din pagina, tab ascuns, demontare, deconectare); cu o salvare in zbor, ultima ciorna pleaca
  // imediat dupa ea
  flush(keepalive = false): void {
    if (this.disposed || this.gone || this.state === 'conflict' || this.state === 'readonly') return;
    if (this.timer !== null) this.clearTimer(this.timer);
    this.timer = null;
    if (this.inFlight) {
      this.flushAfter = { keepalive: keepalive || (this.flushAfter?.keepalive ?? false) };
      return;
    }
    this.start(keepalive);
  }

  // butonul „Reincearca”
  retry(): void {
    if (this.disposed || this.gone || this.state === 'conflict' || this.state === 'readonly') return;
    this.cancelRetry();
    this.attempt = 0;
    this.flush(false);
  }

  // modul doar citire (din /quoting/access): nimic nu mai pleaca; editarile nesalvate raman in instanta
  setReadOnly(readOnly: boolean): void {
    if (this.disposed) return;
    this.readOnlyByAccess = readOnly;
    if (readOnly) {
      if (this.state === 'readonly') return;
      this.cancelTimers();
      this.state = 'readonly';
      this.emit();
      return;
    }
    if (this.state === 'readonly') this.leaveReadOnly();
  }

  // modul s-a citit din nou FULL (saver-stuck-readonly-when-access-reads-full): o instanta oprita doar de un 403 la
  // salvare iese din doar citire, si cand proiectul nu mai e deschis. Una pusa in doar citire de pagina (readOnlyByAccess)
  // ramane pe seama paginii cat proiectul e deschis (efectul ei cheama setReadOnly(false)); cu proiectul parasit (nicio
  // componenta abonata) marcajul paginii nu mai are cine sa-l stearga, deci se sterge aici si editarile tinute pleaca
  // (etapa 2a: held-edits-closed-project-not-resumed-on-full, docs/19 „Probleme cunoscute dupa OR-4, punctul 1”, 1)
  resume(): void {
    if (this.disposed || this.state !== 'readonly') return;
    if (this.readOnlyByAccess) {
      if (this.isMounted) return;
      this.readOnlyByAccess = false;
    }
    this.leaveReadOnly();
  }

  // asteapta salvarile in zbor (si pe cele care pleaca dupa ele)
  async settled(): Promise<void> {
    while (this.inFlight) await this.inFlight;
  }

  dispose(): void {
    this.disposed = true;
    this.cancelTimers();
    this.listeners.clear();
  }

  /* ---------- intern ---------- */
  private leaveReadOnly() {
    this.state = this.hasUnsaved() ? 'dirty' : 'idle';
    if (this.state === 'dirty') this.schedule(Math.min(SAVE_RETRY_MAX_MS, AUTOSAVE_DELAY_MS * 2 ** Math.max(0, this.refusals - 1)));
    this.emit();
  }

  private schedule(ms: number) {
    if (this.timer !== null) this.clearTimer(this.timer);
    this.timer = this.setTimer(() => {
      this.timer = null;
      if (!this.inFlight) this.start(false);
    }, ms);
  }

  private cancelRetry() {
    if (this.retryTimer !== null) this.clearTimer(this.retryTimer);
    this.retryTimer = null;
    this.retryAt = null;
  }

  private cancelTimers() {
    if (this.timer !== null) this.clearTimer(this.timer);
    this.timer = null;
    this.cancelRetry();
  }

  private start(keepalive: boolean): void {
    const d = this.latest;
    if (this.disposed || this.gone || d === undefined || this.revision === null || this.inFlight) return;
    if (this.state === 'conflict' || this.state === 'readonly') return;
    if (this.deps.isOwnerSession && !this.deps.isOwnerSession()) return;
    const key = this.latestKey;
    if (key === this.savedKey) {
      this.cancelRetry();
      this.error = null;
      this.state = this.state === 'idle' ? 'idle' : 'saved';
      this.emit();
      return;
    }
    this.cancelRetry();
    const rev = this.revision;
    const ka = keepalive && (this.deps.byteLength ?? utf8Length)(JSON.stringify({ draft: d })) <= KEEPALIVE_MAX_BYTES;
    this.state = 'saving';
    this.emit();
    let ok = false;
    this.inFlight = this.deps
      .send(d, rev, { keepalive: ka })
      .then(
        (res) => {
          ok = true;
          this.revision = res.draftRevision;
          this.savedKey = key;
          this.saved = d;
          this.attempt = 0;
          this.refusals = 0;
          this.error = null;
          this.deps.onSaved?.(d, res);
        },
        (e: unknown) => this.fail(e),
      )
      .finally(() => {
        this.inFlight = null;
        if (this.disposed) return;
        const after = this.flushAfter;
        this.flushAfter = null;
        // doar citire venit cat salvarea era in zbor (runda 3, follow-up-put-overrides-readonly-state): nimic nu mai pleaca
        // (nici continuarea editarii, nici corectura dupa un 400, nici o reincercare armata de fail) si starea ramane
        // „doar citire”; editarile raman in instanta si pleaca la iesirea din doar citire. Conflictul si proiectul sters
        // isi pastreaza starea (mesajul lor e cel util)
        if (this.readOnlyByAccess && this.state !== 'conflict' && !this.gone) {
          this.cancelTimers();
          this.state = 'readonly';
          this.emit();
          return;
        }
        const changed = this.latestKey !== key;
        if (ok) {
          if (this.latestKey !== this.savedKey) {
            // o iesire ceruta in zbor pleaca acum; altfel editarea continua asteapta pauza obisnuita (follow-up-put-not-debounced)
            if (after) {
              this.start(after.keepalive);
              return;
            }
            this.state = 'dirty';
            this.schedule(AUTOSAVE_DELAY_MS);
            this.emit();
            return;
          }
          this.state = 'saved';
        } else if (this.state === 'error' && changed) {
          // PUT respins, dar ciorna s-a schimbat intre timp (corectura): pleaca ea, nu asteapta urmatoarea editare
          // (save-400-inflight-edit-not-resent); o iesire ceruta in zbor o trimite imediat
          if (after) {
            this.cancelRetry();
            this.start(after.keepalive);
            return;
          }
          if (this.retryTimer === null) this.schedule(AUTOSAVE_DELAY_MS);
        } else if (this.state === 'error' && after && this.retryTimer !== null) {
          // eroare trecatoare si pagina se inchide: o ultima incercare acum (keepalive), nu dupa pauza
          this.cancelRetry();
          this.start(after.keepalive);
          return;
        }
        this.emit();
      });
  }

  private fail(e: unknown) {
    this.error = e;
    const x = e as ErrorLike | null;
    if (x?.status === 409 || x?.code === 'QUOTING_DRAFT_CONFLICT') {
      this.state = 'conflict';
      return;
    }
    if (isAccessRefusal(e)) {
      this.state = 'readonly';
      this.refusals += 1;
      this.deps.onAccessRefused?.(e);
      return;
    }
    this.state = 'error';
    // doar proiectul sters (etapa 2a, gone-saver-never-recovers-after-transient-404): un 404 care trece (membrul readaugat)
    // lasa instanta vie — o editare sau „Reincearca” trimite din nou, cu revizia stiuta (alt membru intre timp → 409)
    if (x?.status === 404 && x.code === 'QUOTING_PROJECT_NOT_FOUND') {
      this.gone = true;
      return;
    }
    if (!isTransientSaveError(e)) return;
    this.attempt += 1;
    const sec = Number(x?.retryAfterSec);
    const wait = Number.isFinite(sec) && sec > 0 ? sec * 1000 : Math.min(SAVE_RETRY_MAX_MS, SAVE_RETRY_BASE_MS * 2 ** (this.attempt - 1));
    this.retryAt = this.now() + wait;
    this.retryTimer = this.setTimer(() => {
      this.retryTimer = null;
      this.retryAt = null;
      this.start(false);
    }, wait);
  }

  private makeSnapshot(): SaverSnapshot {
    return { state: this.state, error: this.error, retryAt: this.retryAt, unsaved: this.hasUnsaved(), version: this.version };
  }

  private emit() {
    this.version += 1;
    this.snap = this.makeSnapshot();
    for (const fn of [...this.listeners]) fn();
  }
}
