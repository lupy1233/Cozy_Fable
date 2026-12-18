'use client';

import { REQUEST_STATUSES, type AdminKpiDto } from '@marketplace/shared';
import { ArrowRight, Check } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { RoleOnlyScreen, useRequireAuth } from '@/lib/require-auth';
import { useKpi } from '@/hooks/use-admin';
import { useBillingReadiness } from '@/hooks/use-billing';
import { STATUS_TONE } from '@/components/ui/badge';
import { Card, CardSection } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { QueryState } from '@/components/ui/query-state';
import { SkeletonCard, SkeletonStatGrid } from '@/components/ui/skeleton';
import { StatCard } from '@/components/ui/stat-card';
import { cn } from '@/lib/utils';
import { ADMIN_AREAS, adminCount, areaActions } from './_components/admin-areas';
import { RulesInForce } from './_components/rules-in-force';

// Tabloul de bord (design 2026-11): intai cozile de lucru — ce asteapta o decizie —, apoi
// cifrele platformei. Fiecare cifra e link catre lista ei. Totul vine din /admin/kpi.
// 2026-12-10 (PO): toate cozile au card (retrageri, cazuri raportate, e-Factura, sarcini esuate),
// iar la final sta ghidul consolei — fiecare zona cu actiunile ei, in cuvinte simple.
export default function AdminDashboardPage() {
  const t = useTranslations('Admin');
  // f4: fara sesiune → login cu intoarcere; alt rol → ecranul de acces
  const auth = useRequireAuth('ADMIN');
  const kpi = useKpi();

  if (auth.status === 'loading') return <SkeletonStatGrid count={3} />;
  if (auth.status === 'wrongRole') return <RoleOnlyScreen role="ADMIN" />;

  return (
    <div className="flex w-full max-w-[1180px] flex-col gap-7">
      <QueryState
        pending={kpi.isPending}
        error={kpi.error}
        onRetry={() => void kpi.refetch()}
        skeleton={
          <div className="flex flex-col gap-6">
            <PageHeader title={t('dashboard')} subtitle={t('dashboardSubtitle')} />
            <SkeletonStatGrid count={3} />
            <SkeletonStatGrid count={6} />
            <SkeletonCard />
          </div>
        }
      >
        {kpi.data && <KpiContent k={kpi.data} />}
      </QueryState>
    </div>
  );
}

type QueueKey = 'companies' | 'payments' | 'disputes' | 'withdrawals' | 'cases' | 'eInvoice' | 'jobs';

function KpiContent({ k }: { k: AdminKpiDto }) {
  // facturile de raportat vin din starea facturarii (aceeasi cerere ca banda de sus)
  const readiness = useBillingReadiness();
  const t = useTranslations('Admin');
  const tCommon = useTranslations('Common');
  const tCompanies = useTranslations('AdminCompanies');
  const tRequests = useTranslations('Requests');
  const format = useFormatter();

  // cozile de lucru; count null = numarul nu se stie (server mai vechi / coada necitita)
  const queues: { key: QueueKey; count: number | null; href: string }[] = [
    { key: 'companies', count: adminCount(k, 'pendingCompanies'), href: '/admin/companies' },
    { key: 'payments', count: adminCount(k, 'pendingPayments'), href: '/admin/payments' },
    { key: 'disputes', count: adminCount(k, 'openDisputes'), href: '/admin/disputes' },
    { key: 'withdrawals', count: adminCount(k, 'pendingWithdrawals'), href: '/admin/withdrawals' },
    { key: 'cases', count: adminCount(k, 'openProjectCases'), href: '/admin/requests' },
    // zona „Export” a platilor: acolo stau cardurile contabile si saltul „De raportat”
    { key: 'eInvoice', count: readiness.data?.eInvoicePendingCount ?? null, href: '/admin/payments#export' },
    { key: 'jobs', count: adminCount(k, 'failedJobs'), href: '/admin/jobs' },
  ];

  const companyRows = orderedEntries(k.companiesByStatus, COMPANY_STATUS_ORDER).map(([code, count]) => ({
    code,
    count,
    label: COMPANY_STATUS_LABEL[code] ? tCompanies(COMPANY_STATUS_LABEL[code]) : null,
    bar: COMPANY_STATUS_BAR[code] ?? 'bg-muted-2',
  }));
  const requestRows = orderedEntries(k.requestsByStatus, REQUEST_STATUSES).map(([code, count]) => ({
    code,
    count,
    label: tRequests.has(`statusValue.${code}`) ? tRequests(`statusValue.${code}`) : null,
    bar: TONE_BAR[STATUS_TONE[code] ?? 'muted'] ?? 'bg-muted-2',
  }));
  // E-admin-platform-58: abonamente active pe codul planului (lipsa = backend vechi).
  // Planurile sunt date: KPI-ul da doar codul, deci codul e si eticheta.
  const planRows = (k.activeSubscriptionsByPlan ?? []).map((r) => ({
    code: r.code,
    count: r.count,
    label: null,
    bar: PLAN_BAR[r.code] ?? 'bg-walnut',
  }));

  // design 2026-12-18: fraza de sus spune cate lucruri asteapta o hotarare (cozile cu numar cunoscut)
  const toDecide = queues.reduce((n, q) => n + (q.count ?? 0), 0);

  return (
    <>
      <header className="flex flex-col gap-1.5">
        <p className="text-meta font-medium uppercase tracking-[0.08em] text-muted-foreground">
          {t('dashboard')} · {format.dateTime(new Date(), { weekday: 'long', day: 'numeric', month: 'long' })}
        </p>
        <h1 className="font-serif text-[2.5rem] leading-[1.1] text-foreground">{t('home.title', { count: toDecide })}</h1>
        <p className="max-w-[68ch] text-base text-muted-foreground">{toDecide > 0 ? t('home.lead') : t('home.leadClear')}</p>
      </header>

      <section aria-labelledby="admin-queues-title" className="flex flex-col gap-3.5">
        <h2 id="admin-queues-title" className="heading-section">
          {t('queues.title')}
        </h2>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(210px,100%),1fr))] gap-4">
          {queues.map((q) => {
            const hot = (q.count ?? 0) > 0;
            return (
              <Card key={q.key} asChild tone={hot ? 'amber' : 'default'} padding="none" interactive>
                <Link
                  href={q.href}
                  className={cn('flex flex-col gap-1.5 px-5 py-[18px]', hot ? 'text-amber' : 'text-foreground')}
                >
                  <span className="text-meta font-medium uppercase tracking-[0.08em]">{t(`queues.${q.key}.label`)}</span>
                  <span className="font-serif text-4xl leading-tight">{q.count === null ? '—' : format.number(q.count)}</span>
                  <span className="text-ui">
                    {q.count === null ? t('queues.unknown') : hot ? t(`queues.${q.key}.waiting`) : t('queues.clear')}
                  </span>
                  <span className="mt-1.5 inline-flex items-center gap-1.5 font-semibold">
                    {hot ? t(`queues.${q.key}.cta`) : t(`queues.${q.key}.view`)}
                    <ArrowRight aria-hidden className="size-4" />
                  </span>
                </Link>
              </Card>
            );
          })}
        </div>
      </section>

      <RulesInForce />

      <section aria-labelledby="admin-figures-title" className="flex flex-col gap-3.5">
        <h2 id="admin-figures-title" className="heading-section">
          {t('figures.title')}
        </h2>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(170px,100%),1fr))] gap-4">
          <StatCard
            href="/admin/requests"
            label={t('kpi.activeClaims')}
            value={format.number(k.activeClaims)}
            hint={t('figures.now')}
          />
          <StatCard
            href="/admin/payments"
            label={t('kpi.activeSubscriptions')}
            value={format.number(k.activeSubscriptions)}
            hint={t('figures.now')}
          />
          <StatCard
            href="/admin/payments"
            label={t('kpi.creditsBalance')}
            value={format.number(k.totalCreditsBalance)}
            hint={t('figures.allCompanies')}
          />
          <StatCard
            href="/admin/requests"
            label={t('kpi.creditsReserved')}
            value={format.number(k.totalCreditsReserved)}
            hint={t('figures.inActiveClaims')}
          />
          <StatCard
            href="/admin/payments"
            label={t('kpi.revenue')}
            value={tCommon('money', { amount: format.number(k.revenueRon) })}
            hint={t('figures.confirmedOrders')}
          />
          <StatCard
            href="/admin/audit"
            label={t('kpi.audit')}
            value={format.number(k.auditEntries)}
            hint={t('figures.sinceLaunch')}
          />
        </div>
      </section>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(300px,100%),1fr))] gap-5">
        <Breakdown title={t('kpi.companies')} rows={companyRows} />
        <Breakdown title={t('kpi.requests')} rows={requestRows} />
        <Breakdown title={t('kpi.subscriptionsByPlan')} rows={planRows} />
      </div>

      <ConsoleGuide />
    </>
  );
}

// Ghidul consolei: fiecare zona cu ce se poate face in ea (aceleasi texte ca in caseta
// „Ce poti face aici” de pe fiecare pagina si ca indicatiile din meniu).
function ConsoleGuide() {
  const t = useTranslations('Admin');
  const tg = useTranslations('Admin.guide');
  const areas = ADMIN_AREAS.filter((a) => a.key !== 'dashboard');
  return (
    <section aria-labelledby="admin-guide-title" className="flex flex-col gap-3.5">
      <div>
        <h2 id="admin-guide-title" className="heading-section">
          {tg('title')}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">{tg('intro')}</p>
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(330px,100%),1fr))] gap-4">
        {areas.map((area) => {
          const Icon = area.icon;
          const actions = areaActions(tg, area.key);
          return (
            <Card key={area.key} as="article" padding="none" className="flex flex-col">
              <div className="flex items-start gap-3 px-5 pt-[18px]">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-walnut-soft text-walnut-deep">
                  <Icon aria-hidden className="size-[18px]" />
                </span>
                <div className="min-w-0">
                  <h3 className="font-semibold leading-tight">{t(`nav.${area.key}`)}</h3>
                  <p className="mt-0.5 text-ui text-muted-foreground">{tg(`areas.${area.key}.hint`)}</p>
                </div>
              </div>
              <ul className="flex flex-1 flex-col gap-1.5 px-5 py-3.5 text-ui">
                {actions.map((action) => (
                  <li key={action} className="flex gap-2">
                    <Check aria-hidden className="mt-[3px] size-4 shrink-0 text-sage" />
                    <span>{action}</span>
                  </li>
                ))}
              </ul>
              <Link
                href={area.href}
                className="flex min-h-11 items-center gap-1.5 border-t border-border px-5 py-2.5 text-sm font-semibold text-walnut hover:text-walnut-deep"
              >
                {tg('open')}: {t(`nav.${area.key}`)}
                <ArrowRight aria-hidden className="size-4" />
              </Link>
            </Card>
          );
        })}
      </div>
    </section>
  );
}

const COMPANY_STATUS_ORDER = ['PENDING_VERIFICATION', 'APPROVED', 'REJECTED', 'SUSPENDED'] as const;
const COMPANY_STATUS_LABEL: Record<string, 'filterPending' | 'filterApproved' | 'filterRejected' | 'filterSuspended'> = {
  PENDING_VERIFICATION: 'filterPending',
  APPROVED: 'filterApproved',
  REJECTED: 'filterRejected',
  SUSPENDED: 'filterSuspended',
};
const COMPANY_STATUS_BAR: Record<string, string> = {
  PENDING_VERIFICATION: 'bg-amber',
  APPROVED: 'bg-sage',
  REJECTED: 'bg-muted-2',
  SUSPENDED: 'bg-crimson',
};
// aceeasi culoare ca pastila de stare a cererii (STATUS_TONE)
const TONE_BAR: Record<string, string> = {
  muted: 'bg-muted-2',
  outline: 'bg-muted-2',
  sage: 'bg-sage',
  amber: 'bg-amber',
  crimson: 'bg-crimson',
  info: 'bg-info',
  walnut: 'bg-walnut',
  ink: 'bg-foreground',
};
const PLAN_BAR: Record<string, string> = {
  SILVER: 'bg-muted-2',
  GOLD: 'bg-brass',
  PLATINUM: 'bg-foreground',
};

// Randurile in ordinea fluxului (nu in ordinea intamplatoare din raspuns); codurile
// necunoscute raman la coada, ca sa nu dispara nimic.
function orderedEntries(data: Record<string, number> | undefined, order: readonly string[]): [string, number][] {
  const entries = Object.entries(data ?? {});
  const rank = (code: string) => {
    const i = order.indexOf(code);
    return i === -1 ? order.length : i;
  };
  return entries.sort((a, b) => rank(a[0]) - rank(b[0]));
}

type BreakdownRow = { code: string; count: number; label: string | null; bar: string };

function Breakdown({ title, rows }: { title: string; rows: BreakdownRow[] }) {
  const t = useTranslations('Admin');
  const format = useFormatter();
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <CardSection title={title} titleSize="section" padding="lg" bodyClassName="gap-2.5">
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('kpi.none')}</p>
      ) : (
        <ul className="flex flex-col gap-2.5">
          {rows.map((r) => (
            <li key={r.code} className="flex flex-col gap-1">
              <span className="flex items-baseline justify-between gap-2.5 text-ui">
                <span className="min-w-0">
                  {r.label ? (
                    // codul tehnic doar in tooltip (etapa 12, k2)
                    <span title={r.code} data-code={r.code}>
                      {r.label}
                    </span>
                  ) : (
                    <span className="font-mono text-xs">{r.code}</span>
                  )}
                </span>
                <span className="font-mono">{format.number(r.count)}</span>
              </span>
              <span aria-hidden className="h-1.5 rounded-full bg-background">
                {/* latimea e calculata din date (minim 4% ca bara sa ramana vizibila) */}
                <span
                  className={cn('block h-1.5 rounded-full', r.bar)}
                  style={{ width: `${Math.max(4, Math.round((r.count / max) * 100))}%` }}
                />
              </span>
            </li>
          ))}
        </ul>
      )}
    </CardSection>
  );
}
