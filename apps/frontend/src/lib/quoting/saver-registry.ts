import type { QueryClient } from '@tanstack/react-query';
import type { QuotingDraft } from '@marketplace/shared';
import { signalSessionLost } from '@/lib/session-lost';
import { disposeBudgets } from './calculate-scheduler';
import type { DraftSaver } from './draft-saver';

// OR-4 c1 runda 2 — registrul instantelor spatiului de lucru (salvarile automate si calculele programate), in afara
// React si FARA motorul de pret (fara importul paginilor de ofertare): deconectarea il goleste sincron, fara sa descarce
// codul ofertarii (logout-cleanup-chunk-import-skips-studio-reset), iar paza de inchidere a filei vede toate salvarile
// membrului de acum, si pe ale proiectelor deja inchise (pending-save-after-unmount-unguarded); ale altui membru nu
// (runda 3, R3-2: vezi „proprietarul” mai jos).
//  - clientul de date (QueryClient) e unul singur, cel curent: schimbarea limbii remonteaza [locale]/layout cu un client
//    nou, iar salvarile scriu in el, nu in cel vechi (qc-captured-at-saver-creation);
//  - flushAllSaves: deconectarea trimite intai ce e nesalvat (cel mult `timeoutMs`), apoi spune ce s-ar pierde.

export const quotingClient: { current: QueryClient | null } = { current: null };
export function bindQuotingClient(qc: QueryClient): void {
  quotingClient.current = qc;
}

const savers = new Map<string, DraftSaver<QuotingDraft>>();
const disposables = new Map<string, { dispose: () => void }>();

/* ------------------------------ proprietarul (runda 3, R3-2: saver-cross-user-after-other-tab-logout) ------------------------------ */
// Nicio ciorna nu pleaca sub sesiunea altui membru decat cel care a facut editarea. Proprietarul unei instante e id-ul
// din cheia ei (`${userId}:${projectId}`, `calc:${userId}:${projectId}`). Sesiunea browserului, comuna filelor, e cheia
// mm_local_owner (= LOCAL_OWNER_KEY din session-cleanup.ts): login o scrie, logout o sterge, in orice fila.
//  - schimbarea venita din alta fila (evenimentul `storage`): instantele celorlalti membri se uita FARA sa trimita
//    (deconectare = niciun membru → toate), iar fila afla ca sesiunea ei s-a schimbat (semnalul „sesiune pierduta”:
//    datele se golesc, omul ajunge la login) — editarile nu se mai pot pierde in tacere intr-o instanta uitata;
//  - inainte de fiecare trimitere (salvare, calcul) cheia se reciteste: alta fila o poate fi scris deja, iar
//    evenimentul vine dupa;
//  - inchiderea filei, deconectarea din fila asta si reluarea dupa abonament vad doar instantele membrului de acum;
//  - o sesiune refacuta (fara login in fila asta, deci fara cheie) o scrie la deschiderea spatiului de lucru.
// Storage indisponibil (mod privat) = nu se poate sti: nu se blocheaza nimic.
export const OWNER_STORAGE_KEY = 'mm_local_owner';
const keyOwner = (key: string) => (key.startsWith('calc:') ? key.slice(5) : key).split(':')[0];

function browserOwner(): string | null | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage.getItem(OWNER_STORAGE_KEY);
  } catch {
    return undefined;
  }
}
export function claimQuotingOwner(userId: string): void {
  installUnloadGuard();
  try {
    if (localStorage.getItem(OWNER_STORAGE_KEY) === null) localStorage.setItem(OWNER_STORAGE_KEY, userId);
  } catch {
    // storage indisponibil
  }
}
// uita, fara sa trimita, tot ce nu e al lui `owner` (null = al nimanui); o salvare uitata → fila afla de schimbare
function sessionChanged(owner: string | null): void {
  let dropped = false;
  for (const [k, s] of [...savers]) {
    if (keyOwner(k) === owner) continue;
    s.dispose();
    savers.delete(k);
    dropped = true;
  }
  for (const [k, d] of [...disposables]) {
    if (keyOwner(k) === owner) continue;
    d.dispose();
    disposables.delete(k);
  }
  if (dropped) signalSessionLost({ source: 'api' });
}
// inainte de trimitere: sesiunea browserului e a altui membru → nu (si se uita instantele care nu sunt ale ei). Fara
// cheie (deconectare nevazuta inca) cererea pleaca fara sesiune si primeste 401 — nu sub alt membru.
export function quotingOwnerActive(owner: string): boolean {
  const current = browserOwner();
  if (current == null || current === owner) return true;
  sessionChanged(current);
  return false;
}
function ownSavers(): DraftSaver<QuotingDraft>[] {
  const current = browserOwner();
  return [...savers.entries()].filter(([k]) => current == null || keyOwner(k) === current).map(([, s]) => s);
}

export function savedSaver(key: string): DraftSaver<QuotingDraft> | undefined {
  return savers.get(key);
}
export function registerSaver(key: string, s: DraftSaver<QuotingDraft>): void {
  savers.set(key, s);
  installUnloadGuard();
}
// proiectul nu mai exista (404): instanta se uita, nu mai cere confirmare la inchidere / deconectare
export function dropSaver(key: string): void {
  savers.get(key)?.dispose();
  savers.delete(key);
}
export function saversOfProject(projectId: string): DraftSaver<QuotingDraft>[] {
  return [...savers.entries()].filter(([k]) => k.endsWith(`:${projectId}`)).map(([, s]) => s);
}
export function registeredDisposable<T extends { dispose: () => void }>(key: string, make: () => T): T {
  let s = disposables.get(key) as T | undefined;
  if (!s) {
    s = make();
    disposables.set(key, s);
  }
  return s;
}

// modul citit FULL: se reiau salvarile membrului de acum oprite de doar citire — cele oprite doar de un 403 la salvare
// (si cu proiectul inchis) si cele puse in doar citire de pagina, daca proiectul nu mai e deschis. Cu proiectul deschis,
// pagina insasi iese din doar citire (setReadOnly(false)): vezi DraftSaver.resume
export function resumeAllSavers(): void {
  for (const s of ownSavers()) s.resume();
}

export interface UnsavedSummary {
  // proiecte cu editari care s-ar pierde
  projects: number;
  // corpuri adaugate, sterse sau schimbate fata de ciorna salvata
  cabinets: number;
}

function changedCabinets(saved: QuotingDraft | undefined, latest: QuotingDraft | undefined): number {
  if (!latest) return 0;
  const before = new Map((saved?.corpuri ?? []).map((c) => [c.id, JSON.stringify(c)]));
  let n = 0;
  const now = new Set<string>();
  for (const c of latest.corpuri ?? []) {
    now.add(c.id);
    if (before.get(c.id) !== JSON.stringify(c)) n += 1;
  }
  for (const id of before.keys()) if (!now.has(id)) n += 1;
  return n;
}

export function unsavedSummary(): UnsavedSummary {
  let projects = 0;
  let cabinets = 0;
  for (const s of ownSavers()) {
    if (!s.atRisk()) continue;
    projects += 1;
    cabinets += changedCabinets(s.savedDraft(), s.current());
  }
  return { projects, cabinets };
}

// trimite acum tot ce e nesalvat si asteapta cel mult `timeoutMs`; raspunsul = ce ramane nesalvat
export async function flushAllSaves(timeoutMs = 2_000): Promise<UnsavedSummary> {
  const pending = ownSavers().filter((s) => s.atRisk());
  if (!pending.length) return { projects: 0, cabinets: 0 };
  for (const s of pending) s.flush(false);
  await Promise.race([Promise.all(pending.map((s) => s.settled())), new Promise((r) => setTimeout(r, timeoutMs))]);
  return unsavedSummary();
}

/* ------------------------------ ce s-a scris pe alte pagini si nu s-a salvat ------------------------------ */
// Traieste aici, nu in React: „inapoi” al browserului inchide pagina, iar schimbarea limbii remonteaza [locale]/layout cu un
// client de date nou. E al sesiunii in care s-a scris: dupa ce in fila intra alt membru, nu se mai da.
const kept = new Map<string, { owner: string | null | undefined; value: unknown }>();
export function keepUnsaved(name: string, value: unknown): void {
  kept.set(name, { owner: browserOwner(), value });
}
export function keptUnsaved<T>(name: string): T | undefined {
  const k = kept.get(name);
  return k && k.owner === browserOwner() ? (k.value as T) : undefined;
}

// la deconectare: nimic din ciornele, calculele si bugetul membrului nu ramane in memoria paginii
export function clearQuotingMemory(): void {
  kept.clear();
  for (const s of savers.values()) s.dispose();
  savers.clear();
  for (const s of disposables.values()) s.dispose();
  disposables.clear();
  disposeBudgets();
}

/* ------------------------------ paza de inchidere a filei ------------------------------ */
// una pe pagina, pentru toate salvarile: la ascunderea / inchiderea filei ultima editare pleaca imediat (keepalive); cu
// editari care s-ar pierde, browserul intreaba inainte de inchidere — si dupa iesirea din spatiul de lucru (o salvare
// care inca se reincearca) sau pe drumul reinnoirii abonamentului (redirectionarea la plata)
let guardInstalled = false;
function installUnloadGuard(): void {
  if (guardInstalled || typeof window === 'undefined') return;
  guardInstalled = true;
  const flushAll = () => {
    for (const s of ownSavers()) s.flush(true);
  };
  // runda 3 (R3-2): alta fila s-a deconectat (cheia stearsa) sau s-a conectat alt membru (cheia rescrisa)
  window.addEventListener('storage', (e: StorageEvent) => {
    if (e.key !== OWNER_STORAGE_KEY && e.key !== null) return;
    sessionChanged(browserOwner() ?? null);
  });
  window.addEventListener('pagehide', flushAll);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushAll();
  });
  window.addEventListener('beforeunload', (e: BeforeUnloadEvent) => {
    if (!ownSavers().some((s) => s.atRisk())) return;
    flushAll();
    e.preventDefault();
    // browserele vechi cer si returnValue
    e.returnValue = '';
  });
}
