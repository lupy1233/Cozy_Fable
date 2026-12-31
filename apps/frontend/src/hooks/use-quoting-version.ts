'use client';

import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

// O versiune inghetata, cu datele ei: `data` = ciorna din clipa inghetarii (cu locul fiecarui corp in camera), `result` = calculul
// ei (redus pentru cine nu vede costurile). Se cere doar cand e nevoie de ea (camera intreaga in 3D) si nu se mai schimba, deci
// se cere o singura data.
export interface QuotingVersionDetail {
  versionNo: number;
  data?: unknown;
  result?: unknown;
}

export const quotingVersionKey = (projectId: string, versionNo: number | null) => ['quoting', 'version', projectId, versionNo] as const;

export function useProjectVersion(projectId: string, versionNo: number | null, enabled: boolean) {
  return useQuery({
    queryKey: quotingVersionKey(projectId, versionNo),
    queryFn: () => api<QuotingVersionDetail>(`/quoting/projects/${projectId}/versions/${versionNo}`),
    enabled: enabled && !!projectId && versionNo !== null,
    staleTime: Infinity,
  });
}
