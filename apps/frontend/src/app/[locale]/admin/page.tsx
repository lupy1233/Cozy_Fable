'use client';

import { REQUEST_STATUSES, type AdminKpiDto } from '@marketplace/shared';
import {
  ArrowRight,
  ArrowUpDown,
  Building2,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  ReceiptText,
  Scale,
  TriangleAlert,
  Undo2,
  type LucideIcon,
} from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { Link } from '@/i18n/routing';
import { useKpi } from '@/hooks/use-admin';
import { useBillingReadiness } from '@/hooks/use-billing';
import { APP_TIME_ZONE } from '@/lib/sla-deadline';
import { adminCount } from './_components/admin-areas';
import { RulesInForce } from './_components/rules-in-force';
import { BtnLink, Card, Head, LoadFailed, Loading, Pair, Tile, type Tone } from './_ui';
import { CalendarDays, CircleCheck, CreditCard } from './_ui/icons';

// Tabloul de bord (design Ivoriu, 2026-12-18): cate lucruri asteapta o hotarare, cozile lor — un rand
// intreg = o singura legatura —, regulile in vigoare si cifrele platformei. Totul din /admin/kpi si
// din starea facturarii; nimic nu se confirma de aici, un clic doar deschide lista.
type QueueKey = 'eInvoice' | 'payments' | 'jobs' | 'companies' | 'disputes' | 'withdrawals' | 'cases';

interface Queue {
  key: QueueKey;
  /** null = numarul nu se stie (server mai vechi / coada necitita); nu e nici zero, nici in suma */
  count: number | null;
  href: string;
  icon: LucideIcon;
  tone: Tone;
}

export default function AdminDashboardPage() {
  const kpi = useKpi();
  if (kpi.isPending) {
    return (
      <div className="adm-col">
        <Loading rows={3} />
        <div className="adm-columns">
          <Loading rows={6} />
          <Loading rows={6} />
        </div>
      </div>
    );
  }
  if (!kpi.data) return <LoadFailed onRetry={() => void kpi.refetch()} />;
  return <Desk k={kpi.data} />;
}

function Desk({ k }: { k: AdminKpiDto }) {
  const t = useTranslations('Admin.desk');
  const format = useFormatter();
  const invoices = useBillingReadiness().data?.eInvoicePendingCount ?? null;

  const queues: Queue[] = [
    { key: 'eInvoice', count: invoices, href: '/admin/payments#export', icon: ReceiptText, tone: 'orange' },
    { key: 'payments', count: adminCount(k, 'pendingPayments'), href: '/admin/payments', icon: CreditCard, tone: 'green' },
    { key: 'jobs', count: adminCount(k, 'failedJobs'), href: '/admin/jobs', icon: TriangleAlert, tone: 'red' },
    { key: 'companies', count: adminCount(k, 'pendingCompanies'), href: '/admin/companies?status=PENDING_VERIFICATION', icon: Building2, tone: 'blue' },
    { key: 'disputes', count: adminCount(k, 'openDisputes'), href: '/admin/disputes', icon: Scale, tone: 'purple' },
    { key: 'withdrawals', count: adminCount(k, 'pendingWithdrawals'), href: '/admin/withdrawals', icon: Undo2, tone: 'blue' },
    { key: 'cases', count: adminCount(k, 'openProjectCases'), href: '/admin/requests', icon: ClipboardList, tone: 'purple' },
  ];
  const total = queues.reduce((n, q) => n + (q.count ?? 0), 0);
  const unknown = queues.some((q) => q.count === null);
  const today = format.dateTime(new Date(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: APP_TIME_ZONE });

  return (
    <>
      <section className="adm-hero">
        <div className="adm-flex adm-date">
          <CalendarDays size={17} /> {today.charAt(0).toUpperCase() + today.slice(1)}
        </div>
        {/* „totul e la zi” doar cand toate cozile au putut fi citite */}
        <h1>{total === 0 && unknown ? t('unknownTitle') : t('title', { count: total })}</h1>
        {!!invoices && (
          <BtnLink variant="primary" href="/admin/payments#export">
            {t('seeInvoices', { count: invoices })} <ArrowRight size={17} />
          </BtnLink>
        )}
      </section>
      <div className="adm-columns">
        <Tasks queues={queues} />
        <RulesInForce />
      </div>
      <Figures k={k} />
      <States k={k} />
    </>
  );
}

function Tasks({ queues }: { queues: Queue[] }) {
  const t = useTranslations('Admin.desk');
  const format = useFormatter();
  const locale = useLocale();
  const [order, setOrder] = useState<'volume' | 'alpha'>('volume');
  const name = (q: Queue) => t(`queues.${q.key}.label`);
  const open = queues
    .filter((q) => q.count !== 0)
    .sort((a, b) => (order === 'alpha' ? name(a).localeCompare(name(b), locale) : (b.count ?? -1) - (a.count ?? -1)));
  const clear = queues.filter((q) => q.count === 0);

  return (
    <Card className="adm-tasks" aria-labelledby="admin-tasks-title">
      <Head id="admin-tasks-title" title={t('tasks')}>
        <label className="adm-sort adm-flex">
          <ArrowUpDown size={15} />
          <span>{t(`order.${order}`)}</span>
          <ChevronDown size={14} />
          <select value={order} aria-label={t('order.label')} onChange={(e) => setOrder(e.target.value as typeof order)}>
            <option value="volume">{t('order.volume')}</option>
            <option value="alpha">{t('order.alpha')}</option>
          </select>
        </label>
      </Head>
      <div>
        {open.map((q) => (
          <Link key={q.key} href={q.href} className="adm-row" data-queue={q.key}>
            <Tile icon={q.icon} tone={q.tone} />
            <div className="adm-grow">
              <b>{name(q)}</b>
              <small>{q.count === null ? t('unknown') : t(`queues.${q.key}.note`)}</small>
            </div>
            <span className="adm-count">{q.count === null ? '—' : format.number(q.count)}</span>
            <span className="adm-arrow">
              <ChevronRight size={18} />
            </span>
          </Link>
        ))}
        {open.length === 0 && <p className="adm-empty">{t('allClear')}</p>}
      </div>
      {clear.length > 0 && (
        <footer className="adm-flex">
          <CircleCheck size={16} /> {t('clear')} <ClearList queues={clear} />
        </footer>
      )}
    </Card>
  );
}

// „retragerile, disputele și cazurile raportate”: virgula sta lipita de cuvantul ei
function ClearList({ queues }: { queues: Queue[] }) {
  const t = useTranslations('Admin.desk');
  const parts: ReactNode[] = [];
  queues.forEach((q, i) => {
    const link = (
      <Link key={q.key} href={q.href}>
        {t(`queues.${q.key}.clear`)}
      </Link>
    );
    if (i > 0 && i === queues.length - 1) parts.push(` ${t('and')} `, link);
    else if (i < queues.length - 2) parts.push(<span key={q.key}>{link},</span>);
    else parts.push(link);
  });
  return <>{parts}</>;
}

function Figures({ k }: { k: AdminKpiDto }) {
  const t = useTranslations('Admin.desk');
  const tc = useTranslations('Common');
  const format = useFormatter();
  const figures = [
    ['activeClaims', format.number(k.activeClaims), '/admin/requests'],
    ['activeSubscriptions', format.number(k.activeSubscriptions), '/admin/payments#subscriptions'],
    ['revenue', tc('money', { amount: format.number(k.revenueRon) }), '/admin/payments'],
    ['creditsBalance', format.number(k.totalCreditsBalance), '/admin/payments'],
    ['creditsReserved', format.number(k.totalCreditsReserved), '/admin/requests'],
    ['audit', format.number(k.auditEntries), '/admin/audit'],
  ] as const;
  return (
    <>
      <h2 className="adm-section">{t('figures.title')}</h2>
      <Card className="adm-stats">
        {figures.map(([key, value, href]) => (
          <Link key={key} href={href} className="adm-stat" title={t(`figures.hint.${key}`)}>
            <div className="adm-between">
              <small>{t(`figures.${key}`)}</small>
              <span className="adm-arrow">
                <ChevronRight size={18} />
              </span>
            </div>
            <b>{value}</b>
          </Link>
        ))}
      </Card>
    </>
  );
}

const COMPANY_STATUS_ORDER = ['PENDING_VERIFICATION', 'APPROVED', 'REJECTED', 'SUSPENDED'] as const;

// Randurile in ordinea fluxului (nu in ordinea intamplatoare din raspuns); codurile necunoscute
// raman la coada, ca sa nu dispara nimic. Codul tehnic sta in tooltip.
function inOrder(data: Record<string, number> | undefined, order: readonly string[]): [string, number][] {
  const rank = (code: string) => (order.includes(code) ? order.indexOf(code) : order.length);
  return Object.entries(data ?? {}).sort((a, b) => rank(a[0]) - rank(b[0]));
}

function States({ k }: { k: AdminKpiDto }) {
  const t = useTranslations('Admin.desk');
  const tc = useTranslations('AdminCompanies');
  const tr = useTranslations('Requests');
  const format = useFormatter();
  const groups: { title: string; rows: [string, number][]; label: (code: string) => string }[] = [
    {
      title: t('states.companies'),
      rows: inOrder(k.companiesByStatus, COMPANY_STATUS_ORDER),
      label: (code) => (tc.has(`statusPlural.${code}`) ? tc(`statusPlural.${code}`) : code),
    },
    {
      title: t('states.requests'),
      rows: inOrder(k.requestsByStatus, REQUEST_STATUSES),
      label: (code) => (tr.has(`statusValue.${code}`) ? tr(`statusValue.${code}`) : code),
    },
    // E-admin-platform-58: KPI-ul da doar codul planului, deci codul e si eticheta
    { title: t('states.subscriptions'), rows: (k.activeSubscriptionsByPlan ?? []).map((r) => [r.code, r.count]), label: (code) => code },
  ];
  return (
    <details className="adm-card adm-gapabove">
      <summary className="adm-head">
        <h2>{t('states.title')}</h2>
        <ChevronDown size={18} />
      </summary>
      <div className="adm-three adm-padded">
        {groups.map((g) => (
          <div className="adm-stack" key={g.title}>
            <h3>{g.title}</h3>
            {g.rows.length === 0 && <p>{t('states.none')}</p>}
            {g.rows.map(([code, count]) => (
              <Pair key={code} name={<span title={code} data-code={code}>{g.label(code)}</span>}>
                {format.number(count)}
              </Pair>
            ))}
          </div>
        ))}
      </div>
    </details>
  );
}
