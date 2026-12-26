'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { production } from '@marketplace/pricing';
import type { QuotingDraft } from '@marketplace/shared';
import { useCallback, useEffect, useRef } from 'react';
import { ApiError, api } from '@/lib/api';
import { FALLBACK_429_MS, budgetFor } from '@/lib/quoting/calculate-scheduler';
import { quotingOwnerActive } from '@/lib/quoting/saver-registry';
import { ESTIMATE_MAX_WAIT_MS, EstimateWaitError, QUOTING_KEYS, pricingKeyFor, refreshAccessOnRefusal } from './use-quoting';

// docs/23 — raspunsul paginii Productie: modelul 3D exact (cu gauri), planul de debitare si regulile folosite, dintr-un
// singur calcul pe server. Merge la fel in doar citire si pentru cine nu vede costurile (raspunsul nu are niciun pret).
//  - ciorna: POST /quoting/projects/:id/production cu ciorna de pe ecran (in doar citire {}: serverul ia ciorna salvata);
//  - o versiune inghetata: GET /quoting/projects/:id/versions/:n/production.
// Calculul intra in bugetul membrului, comun cu /calculate (acelasi contor pe server). Fara citire periodica: se
// recalculeaza la intrare, la „Recalculează”, dupa o editare facuta din pagina si cand se schimba regulile sau catalogul
// firmei (amprenta lor, `catalogStamp` din /quoting/access, e in cheie: un raspuns facut cu alte reguli nu e al cheii de acum).

export type ProductionSource = 'draft' | number;

export interface ProductionAnswer {
  dto: production.ProductionDto;
  // ciorna din care a iesit (cheia ei); null = o versiune inghetata
  draftKey: string | null;
}

export const PRODUCTION_KEYS = {
  // toate raspunsurile, ale oricarui proiect: afterCatalogChange (use-quoting-settings.ts) le scoate cand se schimba regulile
  all: ['quoting', 'production'] as const,
  one: (userId: string, projectId: string, source: ProductionSource, catalogStamp: string | null) => ['quoting', 'production', userId, projectId, source, catalogStamp ?? ''] as const,
};
// dupa o editare din pagina (partea balamalelor) se asteapta putin: apasarile una dupa alta sunt un singur calcul
export const PRODUCTION_DEBOUNCE_MS = 450;

const aborted = () => new DOMException('Aborted', 'AbortError');
const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const stop = () => {
      clearTimeout(id);
      reject(aborted());
    };
    const id = setTimeout(() => {
      signal?.removeEventListener('abort', stop);
      resolve();
    }, ms);
    signal?.addEventListener('abort', stop, { once: true });
  });

// ca estimarea pe metru (use-quoting.ts): asteapta randul la bugetul membrului, nu pleaca sub sesiunea altcuiva
async function withinBudget<T>(userId: string, send: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  const budget = budgetFor(userId);
  for (;;) {
    if (signal?.aborted) throw aborted();
    if (!quotingOwnerActive(userId)) throw new Error('QUOTING_OWNER_CHANGED');
    const now = Date.now();
    const at = budget.nextAt(now);
    if (at <= now) {
      budget.record(now);
      break;
    }
    if (at - now > ESTIMATE_MAX_WAIT_MS) throw new EstimateWaitError(at);
    await sleep(at - now, signal);
  }
  try {
    return await send();
  } catch (e) {
    if (e instanceof ApiError && e.status === 429) {
      const sec = Number(e.retryAfterSec);
      const until = Date.now() + (Number.isFinite(sec) && sec > 0 ? sec * 1000 : FALLBACK_429_MS);
      budget.block(until);
      throw new EstimateWaitError(until);
    }
    throw e;
  }
}

export interface QuotingProduction {
  dto: production.ProductionDto | null;
  // doar asa se fac fisiere: rezultatul e al ciornei de pe ecran si al regulilor de acum, nu se recalculeaza nimic si
  // ultimul calcul nu a esuat
  current: boolean;
  /** se calculeaza acum */
  busy: boolean;
  /** fara internet: calculul cerut asteapta si porneste singur cand revine conexiunea */
  offline: boolean;
  error: unknown;
  recalculate: () => void;
}

export function useQuotingProduction(opts: {
  projectId: string;
  userId: string;
  source: ProductionSource;
  draft: QuotingDraft | undefined;
  readOnly: boolean;
  /** amprenta regulilor si a catalogului firmei (/quoting/access) */
  catalogStamp: string | null;
}): QuotingProduction {
  const { projectId, userId, source, draft, readOnly, catalogStamp } = opts;
  const qc = useQueryClient();
  const isDraft = source === 'draft';
  const shownKey = pricingKeyFor(draft, readOnly);
  const latest = useRef({ draft, shownKey, readOnly });
  latest.current = { draft, shownKey, readOnly };

  const query = useQuery<ProductionAnswer>({
    queryKey: PRODUCTION_KEYS.one(userId, projectId, source, catalogStamp),
    enabled: isDraft ? !!draft : true,
    retry: false,
    // o versiune cu regulile inghetate in ea nu se schimba; ciorna, si versiunile vechi calculate cu regulile de azi ale
    // firmei, se cer din nou la fiecare intrare (altcineva poate schimba regulile inainte sa afle pagina asta)
    staleTime: (q) => (!isDraft && q.state.data?.dto.rulesSource === 'VERSION' ? Infinity : 0),
    refetchOnMount: isDraft ? 'always' : true,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    // alta sursa (o versiune): ce era pe ecran ramane, marcat ca vechi, pana vine calculul ei
    placeholderData: (previous) => previous,
    queryFn: async ({ signal }): Promise<ProductionAnswer> => {
      const guard = { beforeRetry: () => quotingOwnerActive(userId) };
      if (!isDraft) {
        const dto = await withinBudget(userId, () => api<production.ProductionDto>(`/quoting/projects/${projectId}/versions/${source}/production`, { signal }, guard), signal);
        return { dto, draftKey: null };
      }
      let sent = latest.current;
      const dto = await withinBudget(
        userId,
        () => {
          // ciorna de la plecare, nu cea de la intrarea in asteptare
          sent = latest.current;
          const body = sent.readOnly || !sent.draft ? {} : { draft: sent.draft };
          return api<production.ProductionDto & { usedSavedDraft?: boolean }>(`/quoting/projects/${projectId}/production`, { method: 'POST', body: JSON.stringify(body), signal }, guard);
        },
        signal,
      );
      // abonamentul a expirat intre timp: serverul a calculat ciorna salvata, nu pe cea trimisa (nu e a celei de pe ecran)
      if (dto.usedSavedDraft && !sent.readOnly) {
        void qc.invalidateQueries({ queryKey: QUOTING_KEYS.access });
        return { dto, draftKey: '' };
      }
      return { dto, draftKey: sent.shownKey };
    },
  });

  const { data, error, refetch, fetchStatus, isPlaceholderData } = query;
  useEffect(() => {
    if (error) refreshAccessOnRefusal(qc, error);
  }, [error, qc]);

  const own = !!data && !isPlaceholderData;
  // regulile s-au schimbat si calculul nou a esuat (429): sub cheia noua nu exista nimic, iar inlocuitorul tine doar cat se
  // asteapta. Ce era pe ecran ramane, marcat ca vechi
  const kept = useRef<{ source: ProductionSource; dto: production.ProductionDto } | null>(null);
  if (own) kept.current = { source, dto: data.dto };
  const dto = data?.dto ?? (error && kept.current?.source === source ? kept.current.dto : null);

  // doua intrebari diferite. Ciorna de pe ecran nu mai e cea calculata: un calcul nou, dupa o pauza scurta (cel vechi, in
  // zbor, se opreste). Un calcul esuat NU se reia singur, deci eroarea nu intra aici
  const changed = isDraft && own && data.draftKey !== shownKey;
  // si se pot face fisiere din ce e pe ecran? Nu, cat se calculeaza sau cat calculul cerut asteapta internetul (`paused`)
  const busy = fetchStatus === 'fetching';
  const offline = fetchStatus === 'paused';
  const current = own && !changed && !busy && !offline && !error;
  const recalculate = useCallback(() => void refetch(), [refetch]);
  useEffect(() => {
    if (!changed) return;
    const id = setTimeout(() => void refetch(), PRODUCTION_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [changed, shownKey, refetch]);

  return { dto, current, busy, offline, error: error ?? null, recalculate };
}
