'use client';

import type { AuthUser } from '@marketplace/shared';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useEffect } from 'react';
import { Link } from '@/i18n/routing';
import { useMe, useSessionRole } from '@/hooks/use-auth';
import { useLoginRedirect } from '@/lib/use-login-redirect';
import { FirmArea } from '../_firm/firm-area';
import { ClientHome, ClientHomeLoading } from './_components/client-home';
import { FirmDashboardLoading } from './_components/firm-dashboard-loading';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { QueryState } from '@/components/ui/query-state';
import { SkeletonPage } from '@/components/ui/skeleton';

// Ruta protejata client-side: fara user → redirect la /login.
// Aceeasi pagina serveste ambele roluri: clientul are „Acasă” (client-home.tsx),
// firma vede, in consola ei, starea verificarii + abonamentul, urgentele si cifrele preluarilor.

// Impart adresa, nu si codul: panoul firmei foloseste regulile ei (tot pachetul comun, ~150 kB), pe care telefonul
// clientului nu are de ce sa le descarce. Cat vine, firma vede aceeasi forma ca la incarcarea datelor.
const FirmDashboard = dynamic(() => import('./_components/firm-dashboard').then((m) => m.FirmDashboard), {
  loading: () => <FirmDashboardLoading />,
});

export default function DashboardPage() {
  const me = useMe();
  const { role } = useSessionRole();
  const toLogin = useLoginRedirect();

  useEffect(() => {
    if (me.isError) toLogin();
  }, [me.isError, toLogin]);

  // porneste odata cu „cine sunt eu”, deci firma nu asteapta in plus
  useEffect(() => {
    if (role === 'COMPANY_USER') void import('./_components/firm-dashboard').catch(() => {});
  }, [role]);

  if (me.isPending || me.isError) {
    return (
      <FirmArea>
        {/* me.isError -> efectul de mai sus face redirect la /login; skeletonul ramane pana atunci */}
        {role === 'COMPANY_USER' ? (
          <FirmDashboardLoading />
        ) : (
          <QueryState
            pending
            onRetry={() => void me.refetch()}
            skeleton={role === 'CLIENT' ? <ClientHomeLoading /> : <SkeletonPage variant="dashboard" />}
          />
        )}
      </FirmArea>
    );
  }

  const user = me.data;

  return (
    <FirmArea>
      {user.role === 'CLIENT' ? (
        <ClientHome user={user} />
      ) : user.role === 'COMPANY_USER' ? (
        <FirmDashboard user={user} />
      ) : (
        // alte roluri (admin): doar antetul si cardul contului
        <div className="flex flex-col gap-8">
          <DashboardHeader name={user.name} />
          <div className="w-full max-w-md">
            <AccountCard user={user} showRole />
          </div>
        </div>
      )}
    </FirmArea>
  );
}

// Antetul panoului: salutul cu prenumele.
function DashboardHeader({ name }: { name: string }) {
  const ta = useTranslations('Auth');
  const t = useTranslations('Dashboard');
  // numele poate lipsi din raspuns: atunci ramane titlul generic, fara salut
  const firstName = (name ?? '').trim().split(/\s+/)[0];
  if (!firstName) return <PageHeader title={ta('dashboardTitle')} />;
  return <PageHeader kicker={ta('dashboardTitle')} title={t('greeting', { name: firstName })} />;
}

function AccountCard({ user, showRole }: { user: AuthUser; showRole?: boolean }) {
  const t = useTranslations('Dashboard');
  const ta = useTranslations('Auth');
  const tn = useTranslations('Nav');
  const linkClass =
    'inline-flex min-h-11 items-center text-sm font-medium text-walnut hover:text-walnut-deep hover:underline';
  return (
    <Card
      as="section"
      padding="none"
      aria-labelledby="dash-account-title"
      className="flex flex-col gap-3.5 px-5 py-5 sm:px-6"
    >
      <h2 id="dash-account-title" className="heading-section">
        {t('account.title')}
      </h2>
      <div className="flex items-center gap-3.5">
        <Avatar name={user.name} size={48} />
        <div className="min-w-0">
          <p className="font-semibold">{user.name}</p>
          <p className="text-muted-foreground [overflow-wrap:anywhere]">{user.email}</p>
          {showRole && (
            <Badge tone="walnut" className="mt-2">
              {ta(`role.${user.role}`)}
            </Badge>
          )}
        </div>
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-1 border-t border-border pt-3">
        <Link href="/change-password" className={linkClass}>
          {tn('changePassword')}
        </Link>
      </div>
    </Card>
  );
}
