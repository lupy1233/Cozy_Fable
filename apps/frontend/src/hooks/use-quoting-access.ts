'use client';

import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { resumeAllSavers } from '@/lib/quoting/saver-registry';
import type { QuotingAccessDto } from '@/lib/quoting/types';

// Ce trebuie sa stie un meniu despre Ofertare: daca firma o are si daca membrul o poate folosi.
// Fisier separat de use-quoting.ts (2026-12-28): acela aduce motorul de pret (259 kB comprimat), iar meniul e pe fiecare
// pagina, inclusiv pe cele publice. Aici nu se importa nimic din lib/quoting/price-local, @marketplace/pricing sau
// valori din @marketplace/shared (paza: lib/public-bundle.test.ts).

export const QUOTING_KEYS = {
  all: ['quoting'] as const,
  access: ['quoting', 'access'] as const,
  projects: (page: number) => ['quoting', 'projects', page] as const,
  project: (id: string) => ['quoting', 'project', id] as const,
  catalog: (recipeSet: string) => ['quoting', 'catalog', recipeSet] as const,
  engine: (userId: string, projectId: string) => ['quoting', 'engine', userId, projectId] as const,
  templates: ['quoting', 'templates'] as const,
};

// OR-4 2b (D-OR-26): permisiunea de a vedea costurile se poate schimba din setarea firmei cat pagina e deschisa. Cand
// dispare, datele motorului (fotografia de pret) se scot din memorie, iar proiectul, versiunile, documentele si catalogul
// se recitesc (serverul le da acum fara costuri); cand apare, se recitesc ca sa vina cu costurile.
export function applyCostsPermissionChange(qc: QueryClient, previous: QuotingAccessDto | undefined, next: QuotingAccessDto): void {
  if (!previous || previous.permissions.viewCosts === next.permissions.viewCosts) return;
  if (!next.permissions.viewCosts) qc.removeQueries({ queryKey: ['quoting', 'engine'] });
  void qc.invalidateQueries({ queryKey: QUOTING_KEYS.all, predicate: (q) => q.queryKey[1] !== 'access' && q.queryKey[1] !== 'engine' });
}

export async function fetchQuotingAccess(qc: QueryClient): Promise<QuotingAccessDto> {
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
