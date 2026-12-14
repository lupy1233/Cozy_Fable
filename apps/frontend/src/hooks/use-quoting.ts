'use client';

import { useMutation, useQuery, useQueryClient, type QueryClient, type UseQueryResult } from '@tanstack/react-query';
import { uniqueCabinetIds, type QuotingDraft } from '@marketplace/shared';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ApiError, api } from '@/lib/api';
import { CalculateScheduler, FALLBACK_429_MS, budgetFor } from '@/lib/quoting/calculate-scheduler';
import { DraftSaver, isAccessRefusal, type SaverSnapshot } from '@/lib/quoting/draft-saver';
import {
  bindQuotingClient,
  claimQuotingOwner,
  clearQuotingMemory as clearRegistry,
  dropSaver,
  quotingClient,
  quotingOwnerActive,
  registerSaver,
  registeredDisposable,
  resumeAllSavers,
  savedSaver,
  saversOfProject,
} from '@/lib/quoting/saver-registry';
import { draftKeyOf, engineFromPayload, engineMatches, priceDraftLocal, pricingFromResponse, pricingFromTotals, type LocalEngine } from '@/lib/quoting/price-local';
import type {
  CalculateResponse,
  QuotingAccessDto,
  QuotingCatalogDto,
  QuotingEnginePayload,
  QuotingProjectDto,
  QuotingProjectList,
  QuotingTemplateDto,
  WorkspacePricing,
} from '@/lib/quoting/types';

// OR-4 — datele spatiului de lucru (TanStack Query). Datele motorului (preturile de cost) se cer DOAR pentru cine are
// QUOTING_COSTS_VIEW, nu se pastreaza in stocarea browserului (nici in cache-ul HTTP: cache 'no-store' + antetul
// serverului) si au utilizatorul in cheie (la deconectare qc.clear() + clearQuotingMemory()).

export const QUOTING_KEYS = {
  all: ['quoting'] as const,
  access: ['quoting', 'access'] as const,
  projects: (page: number) => ['quoting', 'projects', page] as const,
  project: (id: string) => ['quoting', 'project', id] as const,
  catalog: (recipeSet: string) => ['quoting', 'catalog', recipeSet] as const,
  engine: (userId: string, projectId: string) => ['quoting', 'engine', userId, projectId] as const,
  templates: ['quoting', 'templates'] as const,
};

// modul se reciteste la revenirea in fereastra si o data pe minut: expirarea abonamentului (doar citire) si schimbarile de
// catalog (catalogStamp) se vad fara reincarcarea paginii
export const ACCESS_REFRESH_MS = 60_000;
export const ENGINE_REFRESH_MS = 10 * 60_000;

// OR-4 2b (D-OR-26): permisiunea de a vedea costurile se poate schimba din setarea firmei cat pagina e deschisa. Cand
// dispare, datele motorului (fotografia de pret) se scot din memorie, iar proiectul, versiunile, documentele si catalogul
// se recitesc (serverul le da acum fara costuri); cand apare, se recitesc ca sa vina cu costurile.
export function applyCostsPermissionChange(qc: QueryClient, previous: QuotingAccessDto | undefined, next: QuotingAccessDto): void {
  if (!previous || previous.permissions.viewCosts === next.permissions.viewCosts) return;
  if (!next.permissions.viewCosts) qc.removeQueries({ queryKey: ['quoting', 'engine'] });
  void qc.invalidateQueries({ queryKey: QUOTING_KEYS.all, predicate: (q) => q.queryKey[1] !== 'access' && q.queryKey[1] !== 'engine' });
}

async function fetchQuotingAccess(qc: QueryClient): Promise<QuotingAccessDto> {
  const a = await api<QuotingAccessDto>('/quoting/access');
  applyCostsPermissionChange(qc, qc.getQueryData<QuotingAccessDto>(QUOTING_KEYS.access), a);
  // citit FULL: salvarile oprite de un 403 se reiau, si cand obiectul raspunsului ramane acelasi (structural sharing)
  if (a.mode === 'FULL') resumeAllSavers();
  return a;
}

// OR-4 2d — „Ofertare” in meniul firmei: aceeasi interogare (aceeasi cheie) ca paginile Ofertare, dar fara citirea pe
// minut si la revenirea in fereastra (meniul e pe fiecare pagina a firmei; paginile Ofertare isi tin singure citirea)
export const MENU_ACCESS_STALE_MS = 5 * 60_000;
export function useQuotingMenuAccess(enabled: boolean) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: QUOTING_KEYS.access,
    queryFn: () => fetchQuotingAccess(qc),
    enabled,
    retry: false,
    staleTime: MENU_ACCESS_STALE_MS,
    refetchOnWindowFocus: false,
  });
}
// vizibil dupa plan (unealta activa sau doar citire: documentele generate raman de descarcat) si dupa permisiuni (ruta
// raspunde doar firmei aprobate si membrului cu QUOTING_USE); fara raspuns (eroare, in asteptare) nu apare
export const quotingInMenu = (a: QuotingAccessDto | undefined): boolean => !!a && a.mode !== 'NONE';

export function useQuotingAccess(enabled = true) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: QUOTING_KEYS.access,
    queryFn: () => fetchQuotingAccess(qc),
    enabled,
    retry: false,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
    refetchInterval: ACCESS_REFRESH_MS,
  });
}

export function useQuotingProjects(page: number, enabled = true) {
  return useQuery({
    queryKey: QUOTING_KEYS.projects(page),
    queryFn: () => api<QuotingProjectList>(`/quoting/projects?page=${page}&pageSize=25`),
    enabled,
    retry: false,
    staleTime: 15_000,
  });
}

// proiectul se citeste proaspat la fiecare intrare (o versiune veche din cache nu ajunge peste editari: ciorna afisata e a
// salvarii automate, vezi useProjectDraft) si dupa salvarile aflate in zbor, ca revizia citita sa fie cea de dupa ele
export function useQuotingProject(id: string, enabled = true) {
  return useQuery({
    queryKey: QUOTING_KEYS.project(id),
    queryFn: async () => {
      await settleSavesFor(id);
      return api<QuotingProjectDto>(`/quoting/projects/${id}`);
    },
    enabled: enabled && !!id,
    retry: false,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  });
}

export function useQuotingCatalog(recipeSet: string, enabled = true) {
  return useQuery({
    queryKey: QUOTING_KEYS.catalog(recipeSet),
    queryFn: () => api<QuotingCatalogDto>(`/quoting/catalog?recipeSet=${encodeURIComponent(recipeSet)}`),
    enabled,
    retry: false,
    staleTime: 60_000,
  });
}

// etapa 2a: sabloanele de camera ale firmei (doar citire aici; pagina lor e in etapa 2c). Se cer cand meniul se deschide
export function useQuotingTemplates(enabled: boolean) {
  return useQuery({
    queryKey: QUOTING_KEYS.templates,
    queryFn: () => api<QuotingTemplateDto[]>('/quoting/templates'),
    enabled,
    retry: false,
    staleTime: 60_000,
  });
}

export function useQuotingEngine(projectId: string, userId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: QUOTING_KEYS.engine(userId ?? '-', projectId),
    // fotografia de pret nu intra in cache-ul HTTP al browserului (engine-snapshot-http-disk-cache)
    queryFn: () => api<QuotingEnginePayload>(`/quoting/projects/${projectId}/engine`, { cache: 'no-store' }),
    enabled: enabled && !!userId && !!projectId,
    retry: false,
    staleTime: 5 * 60_000,
    // scoase din memorie imediat ce pagina nu le mai foloseste
    gcTime: 0,
    // preturi proaspete: la revenirea in fereastra, periodic si cand /access anunta alt catalog (useLivePricing)
    refetchOnWindowFocus: true,
    refetchInterval: ENGINE_REFRESH_MS,
  });
}

export function useCreateQuotingProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { title: string; clientName?: string | null }) => api<QuotingProjectDto>('/quoting/projects', { method: 'POST', body: JSON.stringify(input) }),
    onSuccess: (p) => {
      qc.setQueryData(QUOTING_KEYS.project(p.id), p);
      void qc.invalidateQueries({ queryKey: ['quoting', 'projects'] });
    },
  });
}

// 403 al garzii de abonament pe orice cerere /quoting: modul se reciteste (doar citire / fara acces)
export function refreshAccessOnRefusal(qc: QueryClient, e: unknown): boolean {
  if (!isAccessRefusal(e)) return false;
  void qc.invalidateQueries({ queryKey: QUOTING_KEYS.access });
  return true;
}

/* ------------------------------ salvarea automata a ciornei ------------------------------ */
// o instanta pe membru + proiect, in afara React (lib/quoting/draft-saver.ts, tinuta de saver-registry): traieste mai mult
// decat pagina. Clientul de date e cel curent (quotingClient), nu cel de la crearea instantei (schimbarea limbii).
function saverFor(qc: QueryClient, userId: string, projectId: string): DraftSaver<QuotingDraft> {
  bindQuotingClient(qc);
  // runda 3 (R3-2): instanta e a lui userId; nu trimite nimic sub sesiunea altui membru (saver-registry)
  claimQuotingOwner(userId);
  const key = `${userId}:${projectId}`;
  let s = savedSaver(key);
  if (!s) {
    s = new DraftSaver<QuotingDraft>({
      send: (draft, revision, { keepalive }) =>
        api<QuotingProjectDto>(`/quoting/projects/${projectId}`, {
          method: 'PUT',
          headers: { 'If-Match': `"${revision}"` },
          body: JSON.stringify({ draft }),
          keepalive,
        }, { beforeRetry: () => quotingOwnerActive(userId) }),
      keyOf: draftKeyOf,
      // cache-ul tine ciorna locala salvata (nu cea filtrata de server pentru angajat: ar parea „nesalvata”)
      onSaved: (draft, res) =>
        quotingClient.current?.setQueryData(QUOTING_KEYS.project(projectId), (old: QuotingProjectDto | undefined) =>
          old ? { ...old, draft, draftRevision: res.draftRevision, updatedAt: res.updatedAt ?? old.updatedAt } : old,
        ),
      onAccessRefused: (e) => {
        if (quotingClient.current) refreshAccessOnRefusal(quotingClient.current, e);
      },
      isOwnerSession: () => quotingOwnerActive(userId),
    });
    registerSaver(key, s);
  }
  return s;
}

async function settleSavesFor(projectId: string): Promise<void> {
  await Promise.all(saversOfProject(projectId).map((s) => s.settled()));
}

// la deconectare: nimic din ciornele si bugetul membrului nu ramane in memoria paginii (session-cleanup cheama direct
// registrul, fara sa incarce aceasta pagina)
export function clearQuotingMemory(): void {
  clearRegistry();
}

const isNotFound = (e: unknown) => e instanceof ApiError && (e.status === 404 || e.code === 'QUOTING_PROJECT_NOT_FOUND');
// proiectul sters (fara restaurare): singurul 404 dupa care instanta se uita la iesire; alt 404 (contul scos din firma, un
// 404 al infrastructurii) poate trece, deci editarile raman de salvat (etapa 2a, gone-saver-never-recovers-after-transient-404)
const isProjectDeleted = (e: unknown) => e instanceof ApiError && e.code === 'QUOTING_PROJECT_NOT_FOUND';

// starea ecranului spatiului de lucru (runda 3, project-404-refetch-drops-saver-workspace-stays): spatiul de lucru are
// nevoie de ciorna SI de proiect; o citire esuata fara ele arata eroarea (cu „Reincearca”), nu un ecran gol. O reincarcare
// esuata nu ascunde un proiect deja incarcat (load-error-blank-workspace) — cu exceptia lui 404: proiectul sters (sau
// contul scos din firma) inlocuieste spatiul de lucru cu mesajul lui, nu lasa pe ecran un spatiu care nu mai poate salva
export function projectViewState(error: unknown, ready: boolean): { pending: boolean; error: unknown } {
  if (isNotFound(error)) return { pending: false, error };
  return { pending: !error && !ready, error: ready ? null : error };
}

export interface ProjectDraft {
  // ciorna afisata (undefined = inca se incarca); id-urile de corp sunt unice (uniqueCabinetIds)
  draft: QuotingDraft | undefined;
  edit: (fn: (d: QuotingDraft) => QuotingDraft) => void;
  save: SaverSnapshot & { retry: () => void };
  // doar citire cu editari nesalvate (abonamentul a expirat intre timp): se arata ciorna salvata, editarile raman pastrate
  heldEdits: boolean;
  // conflict: reincarca proiectul de pe server (editarile locale se renunta, la cererea utilizatorului); false = citirea
  // a esuat (conflictul ramane, nu se incarca o versiune veche din cache)
  reloadFromServer: () => Promise<boolean>;
}

// Ciorna afisata = a salvarii automate. Regula la montare: daca instanta are ceva nesalvat (editare, salvare in zbor,
// eroare, conflict), ramane ciorna ei; altfel se asteapta o citire REUSITA a proiectului dupa montare si se porneste din
// ea (o citire esuata nu arata versiunea din cache ca proaspata). O revizie mai mica decat cea stiuta (o citire pornita
// inainte de ultima salvare) nu intoarce nimic. Deschiderea nu scrie nimic: id-urile duplicate se fac unice la afisare
// (si de server, la citire), iar prima editare le salveaza.
/** `onLoad`: ciorna a fost (re)incarcata de pe server (citirea de dupa montare, revizia noua a altcuiva, reincarcarea ceruta) */
export function useProjectDraft(opts: { projectId: string; userId: string; project: UseQueryResult<QuotingProjectDto>; readOnly: boolean; onLoad?: () => void }): ProjectDraft {
  const { projectId, userId, project, readOnly } = opts;
  const onLoadRef = useRef(opts.onLoad);
  onLoadRef.current = opts.onLoad;
  const qc = useQueryClient();
  const saver = useMemo(() => saverFor(qc, userId, projectId), [qc, userId, projectId]);
  useEffect(() => bindQuotingClient(qc), [qc]);
  const snap = useSyncExternalStore(saver.subscribe, saver.getSnapshot, saver.getSnapshot);
  const data = project.data;
  // citire reusita dupa montare: momentul datelor se muta (o eroare nu il muta; salvarea proprie da, cu revizia ei).
  // isFetchedAfterMount numara si erorile (errored-project-fetch-treated-as-fresh)
  const [mountUpdatedAt] = useState(() => project.dataUpdatedAt);
  const fresh = project.dataUpdatedAt > mountUpdatedAt;
  const known = saver.knownRevision;
  const newer = !!data && (known === null || data.draftRevision > known);

  useEffect(() => {
    if (!data || !fresh || saver.hasUnsaved() || !newer) return;
    saver.load(data.draft, data.draftRevision);
    onLoadRef.current?.();
  }, [data, fresh, newer, saver]);

  useEffect(() => saver.setReadOnly(readOnly), [saver, readOnly]);

  // demontarea (alt proiect, alta pagina): ultima editare pleaca imediat; salvarea continua in instanta, fara componenta.
  // Inchiderea / ascunderea filei: paza unica din saver-registry (pentru toate instantele).
  // Proiectul sters / inexistent (404 la citire): instanta NU se arunca cat pagina e montata (runda 3: o instanta aruncata
  // inghitea tacut editarile, iar o citire reusita de dupa nu o mai invia) — ecranul arata „proiectul nu exista”
  // (projectViewState); la demontare instanta proiectului sters se uita (nu mai cere confirmare la inchidere /
  // deconectare). Dupa un alt 404 (care poate trece) iesirea trimite ca de obicei, iar editarile raman de salvat
  const notFound = isProjectDeleted(project.error);
  const notFoundRef = useRef(notFound);
  notFoundRef.current = notFound;
  useEffect(
    () => () => {
      if (notFoundRef.current) dropSaver(`${userId}:${projectId}`);
      else saver.flush(false);
    },
    [saver, userId, projectId],
  );

  const readOnlyRef = useRef(readOnly);
  readOnlyRef.current = readOnly;
  const edit = useCallback(
    (fn: (d: QuotingDraft) => QuotingDraft) => {
      if (readOnlyRef.current) return;
      const cur = saver.current();
      // pe ciorna afisata (id-uri unice): corpul editat e cel din lista
      if (cur) saver.edit(fn(uniqueCabinetIds(cur)));
    },
    [saver],
  );

  const reloadFromServer = useCallback(async () => {
    const r = await project.refetch();
    if (!r.isSuccess || !r.data) return false;
    saver.load(r.data.draft, r.data.draftRevision);
    onLoadRef.current?.();
    return true;
  }, [project, saver]);

  // fara nimic nesalvat, se asteapta citirea reusita de dupa montare (o ciorna mai veche din instanta nu se arata nici o
  // clipa); pana ruleaza efectul de incarcare, se arata direct proiectul citit
  const ready = fresh || snap.unsaved;
  const current = !ready ? undefined : newer && !snap.unsaved && data ? data.draft : saver.current();
  const heldEdits = readOnly && snap.unsaved;
  const shown = heldEdits ? (data?.draft ?? current) : current;
  const draft = useMemo(() => (shown ? uniqueCabinetIds(shown) : undefined), [shown]);
  return { draft, edit, save: { ...snap, retry: () => saver.retry() }, heldEdits, reloadFromServer };
}

/* ------------------------------ pretul in timp real ------------------------------ */
// o cerere de calcul: ciorna trimisa (nimic in doar citire: serverul calculeaza ciorna salvata), cheia ei si ciorna
// afisata cand a fost ceruta (rezultatul e „al ei”)
interface CalcRequest {
  body: QuotingDraft | undefined;
  key: string;
  shown: QuotingDraft;
}

// cheia rezultatului pentru ciorna afisata: in doar citire e ciorna salvata, cu continutul ei (o revizie salvata noua =
// alta cheie = alt calcul, nu rezultatul vechi reluat din memorie: readonly-closing-row-never-resolves)
export function pricingKeyFor(draft: QuotingDraft | undefined, readOnly: boolean): string {
  if (!draft) return '';
  return readOnly ? `saved@${draftKeyOf(draft)}` : draftKeyOf(draft);
}

function schedulerFor(userId: string, projectId: string) {
  return registeredDisposable(`calc:${userId}:${projectId}`, () =>
    new CalculateScheduler<CalcRequest, CalculateResponse>({
      // runda 3 (R3-2): nici calculul nu trimite ciorna sub sesiunea altui membru (instanta se uita, raspunsul nu conteaza)
      send: (req) =>
        quotingOwnerActive(userId)
          ? api<CalculateResponse>(`/quoting/projects/${projectId}/calculate`, { method: 'POST', body: JSON.stringify(req?.body ? { draft: req.body } : {}) }, { beforeRetry: () => quotingOwnerActive(userId) })
          : Promise.reject(new Error('QUOTING_OWNER_CHANGED')),
      keyOf: (req) => req?.key ?? '',
      onResult: () => undefined,
      // bugetul e al membrului: comun tuturor proiectelor si taburilor lui
      budget: budgetFor(userId),
    }),
  );
}

// etapa 2a: estimarea pe metru pe server (cine nu vede costurile), la cererea omului. Runda 1: ruta ei (POST
// /quoting/projects/:id/estimate, acces de scriere): serverul calculeaza doar corpurile estimarii, fara liniile extra si
// montajul proiectului (la /calculate le punea la loc din ciorna salvata pentru cine nu vede costurile). Intra in bugetul
// membrului ca orice calcul (acelasi contor pe server, comun cu /calculate). O asteptare scurta a bugetului (pauza de 3 s dupa calculul ciornei, ritmul adaptiv) se
// asteapta, cu „Se calculeaza…”; una lunga (bugetul plin, Retry-After) se spune. Nu pleaca daca omul a renuntat intre timp
// (signal) si nici sub sesiunea altui membru (R3-2)
export const ESTIMATE_MAX_WAIT_MS = 15_000;
export class EstimateWaitError extends Error {
  constructor(public readonly until: number) {
    super('QUOTING_ESTIMATE_WAIT');
    this.name = 'EstimateWaitError';
  }
}
// asteptarea bugetului se opreste odata cu cererea (dialogul inchis): nu mai tine un temporizator degeaba
const sleepMs = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('Aborted', 'AbortError'));
    const onAbort = () => {
      clearTimeout(id);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    const id = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
export async function calculateEstimateOnServer(
  projectId: string,
  userId: string,
  draft: QuotingDraft,
  opts: { signal?: AbortSignal; maxWaitMs?: number; sleep?: (ms: number, signal?: AbortSignal) => Promise<void> } = {},
): Promise<CalculateResponse> {
  const { signal, maxWaitMs = ESTIMATE_MAX_WAIT_MS, sleep = sleepMs } = opts;
  const budget = budgetFor(userId);
  for (;;) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (!quotingOwnerActive(userId)) throw new Error('QUOTING_OWNER_CHANGED');
    const now = Date.now();
    const at = budget.nextAt(now);
    if (at <= now) {
      budget.record(now);
      break;
    }
    if (at - now > maxWaitMs) throw new EstimateWaitError(at);
    await sleep(at - now, signal);
  }
  try {
    return await api<CalculateResponse>(`/quoting/projects/${projectId}/estimate`, { method: 'POST', body: JSON.stringify({ draft }), signal }, { beforeRetry: () => quotingOwnerActive(userId) });
  } catch (e) {
    // abonamentul a expirat intre timp: pagina afla de la server ca e doar citire (dialogul spune de ce nu se poate)
    if (quotingClient.current) refreshAccessOnRefusal(quotingClient.current, e);
    if (e instanceof ApiError && e.status === 429) {
      const sec = Number(e.retryAfterSec);
      const until = Date.now() + (Number.isFinite(sec) && sec > 0 ? sec * 1000 : FALLBACK_429_MS);
      budget.block(until);
      throw new EstimateWaitError(until);
    }
    throw e;
  }
}

export const LOCAL_PRICING_DEBOUNCE_MS = 120;

export interface LivePricing {
  pricing: WorkspacePricing | null;
  // rezultatul e al ciornei afisate (randul de final, zonele, desenul se bazeaza pe el)
  current: boolean;
  // ciorna din care a iesit rezultatul (pentru corpurile schimbate intre timp: zona, desenul)
  pricedDraft: QuotingDraft | null;
  // calculul a renuntat (eroare definitiva / dupa reincercari): il cere din nou
  retry: () => void;
  busy: boolean;
  error: unknown;
  // eroare trecatoare: calculul se reia singur la acest moment (Date.now)
  retryAt: number | null;
  // calculul urmator asteapta bugetul membrului pana la acest moment (Date.now)
  waitUntil: number | null;
  path: 'local' | 'server';
  // ultimul calcul local a durat (ms) — pentru masuratori
  lastMs: number | null;
  // etapa 2a: datele motorului din pagina (doar pe drumul local: cine vede costurile, acces complet), pentru estimarea pe metru
  engine: LocalEngine | null;
}

// cine vede costurile si are unealta activa: calculul in browser (datele motorului de la server);
// altfel (sau daca datele motorului lipsesc / alt motor): /calculate prin CalculateScheduler
export function useLivePricing(opts: {
  projectId: string;
  userId: string | undefined;
  draft: QuotingDraft | undefined;
  viewCosts: boolean;
  readOnly: boolean;
  // din /quoting/access: alt catalog sau alta zi → datele motorului (si calculul pe server) se refac
  catalogStamp?: string | null;
  today?: string;
}): LivePricing {
  const { projectId, userId, draft, viewCosts, readOnly, catalogStamp = null, today = '' } = opts;
  const qc = useQueryClient();
  const wantsLocal = viewCosts && !readOnly;
  const engineQuery = useQuotingEngine(projectId, userId, wantsLocal);
  // OR-4 2b: fara drumul local (costurile ascunse intre timp, D-OR-26) nimic din datele motorului nu ramane in pagina
  const engine: LocalEngine | null = useMemo(() => {
    if (!wantsLocal || !engineQuery.data || !engineMatches(engineQuery.data)) return null;
    return engineFromPayload(engineQuery.data);
  }, [wantsLocal, engineQuery.data]);
  const localFailed = wantsLocal && (engineQuery.isError || (!!engineQuery.data && !engine));
  const path: 'local' | 'server' = wantsLocal && !localFailed ? 'local' : 'server';

  const [pricing, setPricing] = useState<WorkspacePricing | null>(null);
  const [pricedDraft, setPricedDraft] = useState<QuotingDraft | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const retry = useCallback(() => setRetryNonce((n) => n + 1), []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  // runda 2 2a (presentation-failed-while-newer-calc-queued): cheia ciornei care a esuat. Eroarea (si reincercarea) se arata
  // doar cat ciorna afisata e chiar aceea; o editare mai noua, la coada sau in zbor, inseamna „se recalculeaza”
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [retryAt, setRetryAt] = useState<number | null>(null);
  const [waitUntil, setWaitUntil] = useState<number | null>(null);
  const [lastMs, setLastMs] = useState<number | null>(null);

  // datele motorului refuzate (abonament expirat intre timp) → modul se reciteste
  useEffect(() => {
    if (engineQuery.error) refreshAccessOnRefusal(qc, engineQuery.error);
  }, [engineQuery.error, qc]);

  // prospetimea datelor motorului: /access anunta alt catalog sau alta zi decat cele din care au fost luate → o
  // singura reincarcare pe amprenta noua (nu in bucla, daca /engine are deja o amprenta mai noua decat /access)
  const refreshedFor = useRef('');
  useEffect(() => {
    const e = engineQuery.data;
    if (!wantsLocal || !e || !userId || !catalogStamp) return;
    const want = `${catalogStamp}|${today}`;
    if (want === `${e.catalogStamp ?? ''}|${e.today}` || refreshedFor.current === want) return;
    refreshedFor.current = want;
    void qc.invalidateQueries({ queryKey: QUOTING_KEYS.engine(userId, projectId) });
  }, [wantsLocal, engineQuery.data, catalogStamp, today, qc, userId, projectId]);

  // calea locala
  useEffect(() => {
    if (path !== 'local' || !engine || !draft) return;
    setBusy(true);
    const t = setTimeout(() => {
      const t0 = performance.now();
      try {
        const totals = priceDraftLocal(draft, engine);
        setPricing(pricingFromTotals(totals, 'local', engine.engineVersion, draftKeyOf(draft)));
        setPricedDraft(draft);
        setError(null);
        setRetryAt(null);
      } catch (e) {
        setError(e);
        setErrorKey(draftKeyOf(draft));
      } finally {
        setLastMs(Math.round(performance.now() - t0));
        setBusy(false);
      }
    }, LOCAL_PRICING_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [path, engine, draft, retryNonce]);

  // calea prin server
  const freshness = `${catalogStamp ?? ''}|${today}|${retryNonce}`;
  const lastFreshness = useRef(freshness);
  useEffect(() => {
    if (path !== 'server' || !userId || !draft) return;
    if (wantsLocal && engineQuery.isPending) return;
    const s = schedulerFor(userId, projectId);
    s.bind({
      onResult: (res, req) => {
        const p = pricingFromResponse(res, req?.key ?? '');
        setPricing(p);
        setPricedDraft(p.usedSavedDraft ? null : (req?.shown ?? null));
        setError(null);
        setRetryAt(null);
        // ciorna trimisa a fost ignorata: abonamentul a expirat intre timp
        if (p.usedSavedDraft && !readOnly) void qc.invalidateQueries({ queryKey: QUOTING_KEYS.access });
      },
      onError: (e, req, info) => {
        setError(e);
        setErrorKey(req?.key ?? null);
        setRetryAt(info.retryAt);
        refreshAccessOnRefusal(qc, e);
      },
      onBusy: setBusy,
      onWait: setWaitUntil,
    });
    if (lastFreshness.current !== freshness) {
      lastFreshness.current = freshness;
      s.invalidate();
    }
    s.request({ body: readOnly ? undefined : draft, key: pricingKeyFor(draft, readOnly), shown: draft });
    return () => s.release();
  }, [path, userId, projectId, draft, readOnly, wantsLocal, engineQuery.isPending, freshness, qc]);

  const shownKey = draft ? (path === 'local' ? draftKeyOf(draft) : pricingKeyFor(draft, readOnly)) : null;
  const current = !!pricing && shownKey !== null && pricing.draftKey === shownKey;
  const shownError = error && errorKey !== null && errorKey === shownKey ? error : null;
  return { pricing, current, pricedDraft, retry, busy, error: shownError, retryAt: shownError ? retryAt : null, waitUntil, path, lastMs, engine: path === 'local' ? engine : null };
}
