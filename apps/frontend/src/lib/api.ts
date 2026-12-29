import type { ApiErrorBody, ErrorCode } from '@marketplace/shared';
import { signalSessionLost } from './session-lost';

const BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api/v1';

export class ApiError extends Error {
  constructor(
    public readonly code: ErrorCode,
    public readonly status: number,
    message: string,
    public readonly details?: unknown,
    // OR-4: secundele din antetul Retry-After (429 / 503), cand serverul il trimite
    public readonly retryAfterSec?: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

// f3: 401 = sesiune pierduta (nu „nu exista”): paginile arata starea de incarcare, iar
// ascultatorul global (session-lost-listener) duce omul la login.
export function isUnauthorizedError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}

/** Codul de aratat dupa o apasare: al serverului, iar fara raspuns de la el (internet cazut) eroarea generala; null = nicio eroare. */
export function errorCodeOf(error: unknown): ErrorCode | null {
  if (error instanceof ApiError) return error.code;
  return error ? 'INTERNAL_ERROR' : null;
}

function rawFetch(path: string, init?: RequestInit): Promise<Response> {
  // headers se compun EXPLICIT: init venea dupa `headers` si il suprascria
  // integral cand apelul avea headere proprii (Idempotency-Key) → corpul pleca
  // fara Content-Type si DTO-ul ajungea gol pe server (bug claim/oferte, F7)
  const { headers, ...rest } = init ?? {};
  return fetch(`${BASE_URL}${path}`, {
    credentials: 'include', // cookies httpOnly — niciodata JWT in localStorage
    ...rest,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

// Refresh dedupe — un singur refresh in zbor pentru toate requesturile concurente (grace 30s backend)
let refreshInFlight: Promise<boolean> | null = null;

export function refreshSession(): Promise<boolean> {
  refreshInFlight ??= rawFetch('/auth/refresh', { method: 'POST' })
    .then((r) => r.ok)
    .catch(() => false)
    .finally(() => {
      refreshInFlight = null;
    });
  return refreshInFlight;
}

function retryAfterOf(res: Response): number | undefined {
  const raw = res.headers?.get?.('Retry-After');
  const sec = raw == null ? NaN : Number(raw);
  return Number.isFinite(sec) && sec >= 0 ? sec : undefined;
}

async function parseError(res: Response): Promise<ApiError> {
  const retryAfterSec = retryAfterOf(res);
  try {
    const body = (await res.json()) as ApiErrorBody;
    return new ApiError(body.error.code, res.status, body.error.message, body.error.details, retryAfterSec);
  } catch {
    return new ApiError('INTERNAL_ERROR', res.status, res.statusText, undefined, retryAfterSec);
  }
}

const NO_RETRY_PATHS = ['/auth/login', '/auth/refresh', '/auth/register', '/auth/logout'];

// beforeRetry (etapa 2a, api-refresh-retry-resends-under-new-member): cookie-urile sunt ale browserului, deci sesiunea
// reimprospatata poate fi a ALTUI membru conectat intre timp in alta fila. Cine trimite date ale unui membru anume (ciorna
// ofertarii) spune aici daca cererea mai e a lui; fals → nu se retrimite, eroarea e raspunsul 401 de la prima incercare.
// Argument separat: rawFetch intinde init in fetch.
export interface ApiOptions {
  beforeRetry?: () => boolean;
}

export async function api<T>(path: string, init?: RequestInit, opts?: ApiOptions): Promise<T> {
  let res = await rawFetch(path, init);

  // 401 → o singura incercare de refresh + retry (rotation invarianta 3.13)
  if (res.status === 401 && !NO_RETRY_PATHS.includes(path)) {
    const refreshed = await refreshSession();
    if (refreshed && opts?.beforeRetry && !opts.beforeRetry()) throw await parseError(res);
    if (refreshed) res = await rawFetch(path, init);
    // f3: sesiunea s-a pierdut (refresh esuat, sau cererea reluata primeste tot 401) → semnal
    // global (o singura actiune); eroarea merge mai departe
    if (!refreshed || res.status === 401) signalSessionLost({ source: 'api', path });
  }

  if (!res.ok) throw await parseError(res);
  // endpoint-urile void (salvare pin, redenumire/stergere colectie) raspund cu
  // body gol — res.json() ar arunca si mutatia ar parea esuata desi a reusit
  // (bug PO: "Salvat" nu aparea pana la refresh)
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

// E-company-19: descarcare binara prin sesiune (401 → refresh + retry, ca api()). Un <a href>
// direct pica cu 401 JSON dupa expirarea access token-ului (15 min).
export async function apiBlob(path: string): Promise<Blob> {
  let res = await rawFetch(path);
  if (res.status === 401) {
    if (await refreshSession()) res = await rawFetch(path);
    if (res.status === 401) signalSessionLost({ source: 'api', path });
  }
  if (!res.ok) throw await parseError(res);
  return res.blob();
}
