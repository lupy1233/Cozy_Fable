import { useMemo, useSyncExternalStore } from 'react';

// Alegerea vizitatorului pentru cookie-urile de statistici si de publicitate (hotarare PO 2026-12-04).
// Sta in localStorage, doar in acest browser: nu e o data din API si nu se trimite serverului.
// Fara o alegere valabila nu porneste nicio unealta (lib/tracking.ts).

export const CONSENT_STORAGE_KEY = 'cozy.consent';
// Creste cand se schimba categoriile sau furnizorii → vizitatorul este intrebat din nou.
export const CONSENT_VERSION = 1;
// „Te intrebam din nou dupa 6 luni” (Politica de cookie-uri, sectiunea 7)
export const CONSENT_MAX_AGE_MS = 183 * 24 * 60 * 60 * 1000;

export type ConsentChoice = { statistics: boolean; marketing: boolean };
export type StoredConsent = ConsentChoice & { v: number; at: number };

export const NO_CONSENT: ConsentChoice = { statistics: false, marketing: false };

// null = nicio alegere valabila (lipsa, format stricat, versiune veche sau expirata)
export function parseConsent(raw: string | null | undefined, now: number = Date.now()): StoredConsent | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<StoredConsent> | null;
    if (!value || typeof value !== 'object') return null;
    if (value.v !== CONSENT_VERSION) return null;
    if (typeof value.statistics !== 'boolean' || typeof value.marketing !== 'boolean') return null;
    if (typeof value.at !== 'number' || !Number.isFinite(value.at)) return null;
    if (value.at > now + 60_000 || now - value.at > CONSENT_MAX_AGE_MS) return null;
    return { v: value.v, statistics: value.statistics, marketing: value.marketing, at: value.at };
  } catch {
    return null;
  }
}

const listeners = new Set<() => void>();

function readRaw(): string | null {
  try {
    return window.localStorage.getItem(CONSENT_STORAGE_KEY);
  } catch {
    // stocare blocata: nu exista alegere → nu porneste nimic
    return null;
  }
}

export function readConsent(): StoredConsent | null {
  if (typeof window === 'undefined') return null;
  return parseConsent(readRaw());
}

export function writeConsent(choice: ConsentChoice, now: number = Date.now()): void {
  if (typeof window === 'undefined') return;
  const value: StoredConsent = {
    v: CONSENT_VERSION,
    statistics: choice.statistics,
    marketing: choice.marketing,
    at: now,
  };
  try {
    window.localStorage.setItem(CONSENT_STORAGE_KEY, JSON.stringify(value));
  } catch {
    // stocare blocata (mod privat): alegerea nu se pastreaza, deci raman doar cele necesare
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  // alegerea schimbata in alt tab al aceluiasi browser
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === CONSENT_STORAGE_KEY) listener();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

const serverSnapshot = (): string | null | undefined => undefined;

// undefined = inca nu stim (server / hidratare); null = fara alegere valabila; altfel alegerea.
// Instantaneul este textul brut (valoare stabila pentru useSyncExternalStore), interpretat apoi.
export function useConsent(): StoredConsent | null | undefined {
  const raw = useSyncExternalStore<string | null | undefined>(subscribe, readRaw, serverSnapshot);
  return useMemo(() => (raw === undefined ? undefined : parseConsent(raw)), [raw]);
}

// Deschiderea dialogului „Setari cookie-uri” din orice loc (subsol, Politica de cookie-uri).
const OPEN_SETTINGS_EVENT = 'cozy:cookie-settings';

export function openCookieSettings(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(OPEN_SETTINGS_EVENT));
}

export function onOpenCookieSettings(handler: () => void): () => void {
  window.addEventListener(OPEN_SETTINGS_EVENT, handler);
  return () => window.removeEventListener(OPEN_SETTINGS_EVENT, handler);
}
