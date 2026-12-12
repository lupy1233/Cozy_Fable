import type { QueryClient } from '@tanstack/react-query';
import type { QuotingDraft } from '@marketplace/shared';
import { disposeBudgets } from './calculate-scheduler';
import type { DraftSaver } from './draft-saver';

// OR-4 c1 runda 2 — registrul instantelor spatiului de lucru (salvarile automate si calculele programate), in afara
// React si FARA motorul de pret (fara importul paginilor de ofertare): deconectarea il goleste sincron, fara sa descarce
// codul ofertarii (logout-cleanup-chunk-import-skips-studio-reset), iar paza de inchidere a filei vede toate salvarile,
// si pe ale proiectelor deja inchise (pending-save-after-unmount-unguarded, held-edits-lost-on-banner-renew-path).
//  - clientul de date (QueryClient) e unul singur, cel curent: schimbarea limbii remonteaza [locale]/layout cu un client
//    nou, iar salvarile scriu in el, nu in cel vechi (qc-captured-at-saver-creation);
//  - flushAllSaves: deconectarea trimite intai ce e nesalvat (cel mult `timeoutMs`), apoi spune ce s-ar pierde.

export const quotingClient: { current: QueryClient | null } = { current: null };
export function bindQuotingClient(qc: QueryClient): void {
  quotingClient.current = qc;
}

const savers = new Map<string, DraftSaver<QuotingDraft>>();
const disposables = new Map<string, { dispose: () => void }>();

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

// modul citit FULL: salvarile oprite de un 403 se reiau (si ale proiectelor inchise)
export function resumeAllSavers(): void {
  for (const s of savers.values()) s.resume();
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
  for (const s of savers.values()) {
    if (!s.atRisk()) continue;
    projects += 1;
    cabinets += changedCabinets(s.savedDraft(), s.current());
  }
  return { projects, cabinets };
}

// trimite acum tot ce e nesalvat si asteapta cel mult `timeoutMs`; raspunsul = ce ramane nesalvat
export async function flushAllSaves(timeoutMs = 2_000): Promise<UnsavedSummary> {
  const pending = [...savers.values()].filter((s) => s.atRisk());
  if (!pending.length) return { projects: 0, cabinets: 0 };
  for (const s of pending) s.flush(false);
  await Promise.race([Promise.all(pending.map((s) => s.settled())), new Promise((r) => setTimeout(r, timeoutMs))]);
  return unsavedSummary();
}

// la deconectare: nimic din ciornele, calculele si bugetul membrului nu ramane in memoria paginii
export function clearQuotingMemory(): void {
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
    for (const s of savers.values()) s.flush(true);
  };
  window.addEventListener('pagehide', flushAll);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushAll();
  });
  window.addEventListener('beforeunload', (e: BeforeUnloadEvent) => {
    if (![...savers.values()].some((s) => s.atRisk())) return;
    flushAll();
    e.preventDefault();
    // browserele vechi cer si returnValue
    e.returnValue = '';
  });
}
