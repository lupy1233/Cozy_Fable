'use client';

import { REQUEST_STATUSES, type AuthUser, type DashboardActionItemDto } from '@marketplace/shared';
import { ArrowRight, Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, type ReactNode } from 'react';
import { Link } from '@/i18n/routing';
import { useMe, useSessionRole } from '@/hooks/use-auth';
import { useLoginRedirect } from '@/lib/use-login-redirect';
import { useClientDashboardStats } from '@/hooks/use-requests';
import { useRelativeTime } from '@/lib/relative-time';
import { FirmArea } from '../_firm/firm-area';
import { RequestStatusBadge } from '../_components/request-progress';
import { TodoNowCard } from '../_components/todo-now-card';
import { UnpublishedDraftCard } from './_components/unpublished-draft-card';
import { FirmDashboard, FirmDashboardLoading } from './_components/firm-dashboard';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { LoadError, QueryState } from '@/components/ui/query-state';
import { SkeletonCard, SkeletonPage } from '@/components/ui/skeleton';
import { StatCard } from '@/components/ui/stat-card';

// Ruta protejata client-side: fara user → redirect la /login.
// Aceeasi pagina serveste ambele roluri: clientul vede ce are de facut si cererile lui,
// firma vede, in consola ei, starea verificarii + abonamentul, urgentele si cifrele preluarilor.
// „De facut acum” e mereu primul bloc; „Cerere noua” sta in antetul aplicatiei.
export default function DashboardPage() {
  const me = useMe();
  const { role } = useSessionRole();
  const toLogin = useLoginRedirect();

  useEffect(() => {
    if (me.isError) toLogin();
  }, [me.isError, toLogin]);

  if (me.isPending || me.isError) {
    return (
      <FirmArea>
        {/* me.isError -> efectul de mai sus face redirect la /login; skeletonul ramane pana atunci */}
        {role === 'COMPANY_USER' ? (
          <FirmDashboardLoading />
        ) : (
          <QueryState pending onRetry={() => void me.refetch()} skeleton={<SkeletonPage variant="dashboard" />} />
        )}
      </FirmArea>
    );
  }

  const user = me.data;

  return (
    <FirmArea>
      {user.role === 'CLIENT' ? (
        <ClientDashboard user={user} />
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

const TWO_COLUMNS = 'grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]';

// Antetul panoului: salutul cu prenumele, rezumatul lucrurilor de facut.
function DashboardHeader({
  name,
  subtitle,
  actions,
}: {
  name: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
}) {
  const ta = useTranslations('Auth');
  const t = useTranslations('Dashboard');
  // numele poate lipsi din raspuns: atunci ramane titlul generic, fara salut
  const firstName = (name ?? '').trim().split(/\s+/)[0];
  if (!firstName) return <PageHeader title={ta('dashboardTitle')} subtitle={subtitle} actions={actions} />;
  return (
    <PageHeader
      kicker={ta('dashboardTitle')}
      title={t('greeting', { name: firstName })}
      subtitle={subtitle}
      actions={actions}
    />
  );
}

// „Ai 3 lucruri de facut. Cel mai apropiat termen este in 2 zile.”
function TodoSummary({ items }: { items: DashboardActionItemDto[] }) {
  const t = useTranslations('Dashboard.todo');
  const relative = useRelativeTime();
  // termenul cel mai apropiat dintre cele care nu au trecut (ISO UTC se ordoneaza lexicografic)
  const nearest = items
    .map((a) => a.dueAt)
    .filter((d): d is string => !!d && Date.parse(d) > Date.now())
    .sort()[0];
  return (
    <>
      {t('summary', { count: items.length })}
      {nearest && ` ${t('nearest', { when: relative(nearest) })}`}
    </>
  );
}

function DashboardSkeleton() {
  return (
    <div className={TWO_COLUMNS}>
      <SkeletonCard lines={4} />
      <SkeletonCard lines={3} />
    </div>
  );
}

// Link de antet de card: „Toate cererile →”.
function ArrowLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-walnut hover:text-walnut-deep hover:underline"
    >
      {children}
      <ArrowRight aria-hidden className="h-3.5 w-3.5" />
    </Link>
  );
}

function AccountCard({
  user,
  showRole,
  showCollections,
}: {
  user: AuthUser;
  showRole?: boolean;
  showCollections?: boolean;
}) {
  const t = useTranslations('Dashboard');
  const ta = useTranslations('Auth');
  const tn = useTranslations('Nav');
  const ti = useTranslations('Inspiration');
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
        {showCollections && (
          <Link href="/inspiration/boards" className={linkClass}>
            {ti('myBoards')}
          </Link>
        )}
      </div>
    </Card>
  );
}

// ───────────────────────── client ─────────────────────────

function ClientDashboard({ user }: { user: AuthUser }) {
  const t = useTranslations('Dashboard');
  const tr = useTranslations('Requests');
  const relative = useRelativeTime();
  const stats = useClientDashboardStats();
  const s = stats.data;

  return (
    <div className="flex flex-col gap-8">
      <DashboardHeader
        name={user.name}
        subtitle={s ? <TodoSummary items={s.actions ?? []} /> : undefined}
      />

      {/* b4: ciorna nepublicata din acest browser (de ex. dupa confirmarea emailului) */}
      <UnpublishedDraftCard />

      {stats.isPending ? (
        <DashboardSkeleton />
      ) : stats.isError ? (
        <LoadError onRetry={() => void stats.refetch()} />
      ) : s ? (
        <div className={TWO_COLUMNS}>
          <div className="flex min-w-0 flex-col gap-6">
            <TodoNowCard items={s.actions ?? []} />

            {/* activitate recenta */}
            <Card as="section" padding="none" aria-labelledby="dash-recent-title">
              <div className="flex flex-wrap items-center justify-between gap-x-3 px-5 pb-2.5 pt-4 sm:px-6">
                <h2 id="dash-recent-title" className="heading-section">
                  {t('client.recent')}
                </h2>
                <ArrowLink href="/requests">{t('client.allRequests')}</ArrowLink>
              </div>
              {s.recent.length === 0 ? (
                <div className="border-t border-border px-5 sm:px-6">
                  {/* fara nicio cerere, crearea primeia e actiunea principala a ecranului */}
                  <EmptyState
                    size="sm"
                    variant="plain"
                    title={t('client.noRequests')}
                    action={
                      <Button asChild variant="walnut" size="lg">
                        <Link href="/requests/new">
                          <Plus aria-hidden />
                          {t('client.newRequest')}
                        </Link>
                      </Button>
                    }
                  />
                </div>
              ) : (
                <ul className="divide-y divide-border border-t border-border">
                  {s.recent.map((r) => (
                    <li
                      key={r.id}
                      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3.5 sm:px-6"
                    >
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <Link href={`/requests/${r.id}`} className="break-words font-medium hover:underline">
                          {r.title || tr('untitled')}
                        </Link>
                        <span className="font-mono text-xs text-muted-foreground">{relative(r.updatedAt)}</span>
                      </div>
                      <RequestStatusBadge status={r.status} />
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <aside className="flex min-w-0 flex-col gap-6">
            <ClientSummaryCard
              totalRequests={s.totalRequests}
              activeClaims={s.activeClaims}
              offersReceived={s.offersReceived}
              byStatus={s.byStatus}
            />
            <AccountCard user={user} showCollections />
          </aside>
        </div>
      ) : null}
    </div>
  );
}

// „Cererile tale, pe scurt”: cifrele principale + distributia pe statusuri.
function ClientSummaryCard({
  totalRequests,
  activeClaims,
  offersReceived,
  byStatus,
}: {
  totalRequests: number;
  activeClaims: number;
  offersReceived: number;
  byStatus: Partial<Record<(typeof REQUEST_STATUSES)[number], number>>;
}) {
  const t = useTranslations('Dashboard.client');
  const tr = useTranslations('Requests');
  // in ordinea drumului cererii, doar statusurile care au cereri
  const statuses = REQUEST_STATUSES.filter((status) => (byStatus[status] ?? 0) > 0);
  const tile = 'min-w-0 [overflow-wrap:anywhere]';

  return (
    <Card
      as="section"
      padding="none"
      aria-labelledby="dash-summary-title"
      className="flex flex-col gap-4 px-5 pb-6 pt-5 sm:px-6"
    >
      <h2 id="dash-summary-title" className="heading-section">
        {t('summaryTitle')}
      </h2>
      <div className="grid grid-cols-3 gap-2.5">
        <StatCard variant="inline" label={t('totalRequests')} value={totalRequests} className={tile} />
        <StatCard variant="inline" label={t('activeClaims')} value={activeClaims} className={tile} />
        <StatCard variant="inline" label={t('offersReceived')} value={offersReceived} className={tile} />
      </div>
      {statuses.length > 0 && (
        <div className="flex flex-col gap-2 border-t border-border pt-4">
          <h3 className="label">{t('byStatus')}</h3>
          <div className="flex flex-wrap gap-2">
            {statuses.map((status) => (
              <Link key={status} href="/requests" className="rounded-full transition-opacity hover:opacity-80">
                <RequestStatusBadge
                  status={status}
                  label={`${tr(`statusValue.${status}`)} · ${byStatus[status] ?? 0}`}
                />
              </Link>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}
