'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AuthUser, LoginInput, RegisterInput } from '@marketplace/shared';
import { useTranslations } from 'next-intl';
import { useCallback, useRef, useState } from 'react';
import { useHydrated } from '@/hooks/use-hydrated';
import { api, ApiError } from '@/lib/api';
import { flushAllSaves, unsavedSummary } from '@/lib/quoting/saver-registry';
import { adoptLocalOwner, clearUserLocalData, forgetLocalOwner } from '@/lib/session-cleanup';
import { useSessionHint, useSetSessionHint } from '@/lib/session-hint-context';
import { AUTH_QUERY_KEY, clearSessionLost } from '@/lib/session-lost';

const AUTH_KEY = AUTH_QUERY_KEY;

// SEC2-11 (E-admin-platform-5): fara cookie-uri de sesiune serverul raspunde 200 { user: null },
// deci vizitatorul anonim nu mai declanseaza un /auth/refresh esuat. Transformam null intr-un
// ApiError 401 local ca garzile existente (me.isError → /login) sa ramana neschimbate.
export async function fetchMe(): Promise<AuthUser> {
  const { user } = await api<{ user: AuthUser | null }>('/auth/me');
  if (!user) throw new ApiError('UNAUTHORIZED', 401, 'No session');
  return user;
}

export function useMe() {
  return useQuery({
    queryKey: AUTH_KEY,
    queryFn: fetchMe,
    retry: false,
    // D1 (bucla pe /marketplace): fara asta, fiecare componenta noua cu useMe (de ex. mesajul
    // de abonament, randat doar cand me NU e pending) relua /auth/me dupa eroare → me redevenea
    // pending → pagina ascundea componenta → eroare → o randa iar → … sute de cereri pe secunda,
    // iar garda (me.isError → login) se reapela si repornea navigarea la nesfarsit.
    // Dupa eroare, „cine sunt eu” se reface doar explicit: login (setQueryData), logout
    // (qc.clear), ascultatorul de sesiune / socketul (reset / invalidate), refetch.
    retryOnMount: false,
    // review M1: tabul ramas „vizitator” afla de login-ul facut in alt tab (ex. confirmarea
    // e-mailului): DOAR cat e in eroare, la revenirea in tab, o singura cerere (retry: false).
    // Cu sesiune buna nu se reia nimic (providers.tsx: refetchOnWindowFocus false in rest).
    refetchOnWindowFocus: (query) => query.state.status === 'error',
    staleTime: 60_000,
  });
}

// Rolul pentru randarea headerului: cat useMe e pending, indiciul venit de pe server; dupa
// eroare (401) nu mai exista rol, deci nici navigatie.
// 2026-12-28: o parte a paginii care se hidrateaza mai tarziu (Suspense, next/dynamic) poate gasi /auth/me deja raspuns.
// Prima ei randare ramane cea a serverului (doar indiciul), altfel React arunca HTML-ul primit si o ia de la capat.
export function useSessionRole() {
  const me = useMe();
  const hint = useSessionHint();
  if (!useHydrated()) return { role: hint, user: null, pending: true };
  return {
    role: me.data?.role ?? (me.isPending ? hint : null),
    user: me.data ?? null,
    pending: me.isPending,
  };
}

export function useLogin() {
  const qc = useQueryClient();
  const setHint = useSetSessionHint();
  return useMutation({
    mutationFn: (input: LoginInput) =>
      api<{ user: AuthUser }>('/auth/login', { method: 'POST', body: JSON.stringify(input) }),
    // alt cont logat anterior in acest browser → curatenie INAINTE de setarea noului user
    onSuccess: ({ user }) => {
      clearSessionLost();
      void adoptLocalOwner(qc, user.id);
      qc.setQueryData(AUTH_KEY, user);
      setHint(user.role);
    },
  });
}

// returnTo: adresa de intoarcere (b4) — serverul o pune in linkul de confirmare doar
// daca e in lista lui scurta de cai permise; altfel o ignora in tacere.
export type RegisterRequest = RegisterInput & { returnTo?: string };

export function registerBody(input: RegisterRequest): string {
  return JSON.stringify({ ...input, phone: input.phone || undefined, returnTo: input.returnTo || undefined });
}

export function useRegister() {
  return useMutation({
    mutationFn: (input: RegisterRequest) =>
      api<{ user: AuthUser }>('/auth/register', { method: 'POST', body: registerBody(input) }),
  });
}

// OR-4 c1 runda 2 (R2): deconectarea goleste ciornele de ofertare din fila. Intai se trimite ce e nesalvat (cel mult
// LOGOUT_FLUSH_MS); daca tot ramane ceva, se cere confirmarea, cu cate proiecte si corpuri s-ar pierde („Anulează”
// pastreaza sesiunea). O deconectare din ALTA fila nu poate intreba aici: registrul ofertarii (saver-registry) vede cheia
// de proprietar stearsa si uita editarile nesalvate din fila asta FARA sa le trimita, apoi fila ajunge la login (runda 3,
// R3-2; la fel la conectarea altui membru in alta fila).
export const LOGOUT_FLUSH_MS = 2_000;

export function useLogout() {
  const qc = useQueryClient();
  const setHint = useSetSessionHint();
  const t = useTranslations('Quoting.logout');
  const [flushing, setFlushing] = useState(false);
  const busy = useRef(false);
  const m = useMutation({
    mutationFn: () => api<{ loggedOut: boolean }>('/auth/logout', { method: 'POST' }),
    // onSettled: si un logout esuat pe un calculator partajat sterge datele locale.
    // qc.clear acopera si ['auth']; guard-urile redirectioneaza pe me.isError (401).
    onSettled: () => {
      clearSessionLost();
      void clearUserLocalData(qc);
      forgetLocalOwner();
      // altfel, dupa qc.clear(), me redevine pending si indiciul vechi ar reaparea o clipa
      setHint(null);
    },
  });
  const rawMutate = m.mutate;
  const mutate = useCallback(
    (vars?: void, opts?: Parameters<typeof rawMutate>[1]) => {
      // dublu clic in timpul salvarii: o singura deconectare
      if (busy.current) return;
      // nimic nesalvat in ofertare: imediat, ca inainte
      if (unsavedSummary().projects === 0) {
        rawMutate(vars, opts);
        return;
      }
      busy.current = true;
      setFlushing(true);
      void flushAllSaves(LOGOUT_FLUSH_MS).then((left) => {
        busy.current = false;
        setFlushing(false);
        if (left.projects > 0 && !window.confirm(t('unsaved', { projects: left.projects, cabinets: left.cabinets }))) return;
        rawMutate(vars, opts);
      });
    },
    [rawMutate, t],
  );
  return { ...m, mutate, isPending: m.isPending || flushing };
}

export function useVerifyEmail() {
  return useMutation({
    mutationFn: (token: string) =>
      api<{ verified: boolean }>('/auth/verify-email', {
        method: 'POST',
        body: JSON.stringify({ token }),
      }),
  });
}

// L0-A — retrimitere confirmare / parola uitata / resetare / schimbare parola.
// Serverul raspunde uniform la resend + forgot (anti-enumerare).

export function useResendVerification() {
  return useMutation({
    mutationFn: (email: string) =>
      api<{ sent: boolean }>('/auth/resend-verification', {
        method: 'POST',
        body: JSON.stringify({ email }),
      }),
  });
}

export function useForgotPassword() {
  return useMutation({
    mutationFn: (email: string) =>
      api<{ sent: boolean }>('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email }),
      }),
  });
}

export function useResetPassword() {
  return useMutation({
    mutationFn: (input: { token: string; password: string }) =>
      api<{ reset: boolean }>('/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
  });
}

export function useChangePassword() {
  return useMutation({
    mutationFn: (input: { currentPassword: string; newPassword: string }) =>
      api<{ changed: boolean }>('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
  });
}
