'use client';

import { useParams } from 'next/navigation';
import { RoleOnlyScreen, useRequireAuth } from '@/lib/require-auth';
import { QueryState } from '@/components/ui/query-state';
import { SkeletonPage } from '@/components/ui/skeleton';
import { useQuotingAccess } from '@/hooks/use-quoting';
import { NoAccessScreen } from '../_components/access-notice';
import { loadErrorFallback } from '../_components/notices';
import { Workspace } from '../_components/workspace';

// OR-4 — spatiul de lucru al unui proiect de ofertare (lista corpurilor + panoul lateral, pret in timp real)
export default function QuotingProjectPage() {
  const auth = useRequireAuth('COMPANY_USER');
  const params = useParams<{ projectId: string }>();
  const access = useQuotingAccess(auth.status === 'ok');
  if (auth.status === 'loading') return <SkeletonPage variant="detail" />;
  if (auth.status === 'wrongRole') return <RoleOnlyScreen role="COMPANY_USER" />;
  return (
    // accesul se reciteste o data pe minut: o recitire esuata nu inchide spatiul de lucru deschis; firma neaprobata /
    // suspendata primeste ecranul de blocaj cu linkul potrivit, nu „Reincearca” (quoting-load-errors-generic)
    <QueryState
      pending={access.isPending}
      error={access.data ? null : access.error}
      onRetry={() => void access.refetch()}
      errorFallback={loadErrorFallback(access.error, () => void access.refetch())}
      skeleton={<SkeletonPage variant="detail" />}
    >
      {access.data &&
        (access.data.mode === 'NONE' ? (
          <NoAccessScreen />
        ) : (
          <Workspace projectId={params.projectId} userId={auth.user!.id} access={access.data} />
        ))}
    </QueryState>
  );
}
