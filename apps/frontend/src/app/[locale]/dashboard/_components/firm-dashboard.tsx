'use client';

import { CLAIM_SLOT_STATUSES, type AuthUser, type CompanyDto, type DashboardActionItemDto, type DashboardActionKind } from '@marketplace/shared';
import { ArrowRight, CalendarCheck, ChevronRight, Hourglass, MessageCircleQuestion, TriangleAlert, UserRoundX, type LucideIcon } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { Link } from '@/i18n/routing';
import { useCompanyDashboardStats, useMyCompany } from '@/hooks/use-company';
import { useSubscription } from '@/hooks/use-marketplace';
import { useMoney } from '@/hooks/use-money';
import { usePenaltyStatus } from '@/hooks/use-penalties';
import { ApiError } from '@/lib/api';
import { useRelativeTime } from '@/lib/relative-time';
import { APP_TIME_ZONE } from '@/lib/sla-deadline';
import { FirmRulesLink } from '../../_components/firm-rules-link';
import { TODO_DUE_KEY, todoHref } from '../../_components/todo-now-card';
import { Meter } from '../../_firm/meter';
import { Badge, BtnLink, Card, Empty, Head, LoadFailed, Loading, Pair, Tile, type Tone } from '../../admin/_ui';
import { CalendarDays } from '../../admin/_ui/icons';
import { SubscriptionStatusNotice, useSubscriptionLapsed } from '../../marketplace/_components/subscription-status-notice';
import { CompanySetupCard, TrialNotice } from './company-setup-card';
import { formatQuoteTotals } from './format-quote-totals';

type Stats = NonNullable<ReturnType<typeof useCompanyDashboardStats>['data']>;

const MAX_PENALTY_EVENTS = 3;
// acelasi prag ca bannerul din „Firma mea” si din portofel
const SUBSCRIPTION_WARN_DAYS = 7;

export function FirmDashboardLoading() {
  return (
    <div className="adm-col">
      <Loading rows={3} />
      <div className="adm-columns">
        <Loading rows={5} />
        <Loading rows={5} />
      </div>
    </div>
  );
}

// Panoul firmei (design Ivoriu, 2026-12-19): cate lucruri au termen, lista lor — un rand intreg = o
// singura legatura —, creditele si cifrele preluarilor. Aceleasi date ca inainte (dashboard-stats).
export function FirmDashboard({ user }: { user: AuthUser }) {
  const t = useTranslations('Dashboard');
  const tc = useTranslations('Company');
  const stats = useCompanyDashboardStats();
  const s = stats.data;
  // firma inca ne-creata (onboarding -> 404) -> fara statistici; orice alta eroare se vede, cu Reincearca
  const noCompany = stats.isError && stats.error instanceof ApiError && stats.error.status === 404;

  return (
    <div className="adm-col">
      <Hero user={user} stats={s} />
      <SubscriptionStatusNotice />
      <TrialNotice />
      {stats.isPending ? (
        <div className="adm-columns">
          <Loading rows={5} />
          <Loading rows={5} />
        </div>
      ) : noCompany ? (
        <Empty title={tc('onboardingTitle')}>
          <p>{tc('onboardingSubtitle')}</p>
          <BtnLink variant="primary" href="/company">
            {t('company.startOnboarding')}
          </BtnLink>
        </Empty>
      ) : stats.isError ? (
        <LoadFailed onRetry={() => void stats.refetch()} />
      ) : s ? (
        <Desk s={s} />
      ) : null}
    </div>
  );
}

function Hero({ user, stats }: { user: AuthUser; stats: Stats | undefined }) {
  const t = useTranslations('Dashboard');
  const ta = useTranslations('Auth');
  const format = useFormatter();
  const today = format.dateTime(new Date(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: APP_TIME_ZONE });
  // numele poate lipsi din raspuns: atunci ramane titlul generic, fara salut
  const firstName = (user.name ?? '').trim().split(/\s+/)[0];
  const items = stats?.actions ?? [];
  const setup = stats?.setup;
  return (
    <section className="adm-hero">
      <div className="adm-flex adm-date">
        <CalendarDays size={17} /> {today.charAt(0).toUpperCase() + today.slice(1)}
      </div>
      <h1>{firstName ? t('greeting', { name: firstName }) : ta('dashboardTitle')}</h1>
      {stats && (
        <p>
          {setup && !setup.complete && items.length === 0 ? (
            t('setup.progressLabel', { done: setup.requiredDone, total: setup.requiredTotal })
          ) : (
            <TodoSummary items={items} />
          )}
        </p>
      )}
      <div className="adm-actions">
        <CompanyBadges />
      </div>
    </section>
  );
}

// „Ai 3 lucruri urgente. Cel mai apropiat termen este in 2 zile.”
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
      {t('summaryFirm', { count: items.length })}
      {nearest && ` ${t('nearest', { when: relative(nearest) })}`}
    </>
  );
}

const COMPANY_TONE: Record<CompanyDto['status'], Tone> = {
  PENDING_VERIFICATION: 'blue',
  APPROVED: 'green',
  REJECTED: 'red',
  SUSPENDED: 'red',
};

// Starea verificarii firmei + abonamentul; fiecare eticheta duce la pagina ei.
function CompanyBadges() {
  const t = useTranslations('Dashboard.company');
  const status = useMyCompany().data?.status;
  if (!status) return null;
  return (
    <>
      <Link href="/company">
        <Badge tone={COMPANY_TONE[status]} dot>
          {t(`statusPill.${status}`)}
        </Badge>
      </Link>
      {/* abonamentul se poate citi doar pentru o firma aprobata (altfel API-ul raspunde 403) */}
      {status === 'APPROVED' && <SubscriptionBadge />}
    </>
  );
}

function SubscriptionBadge() {
  const t = useTranslations('Dashboard.company');
  const tb = useTranslations('Billing');
  const tm = useTranslations('Marketplace');
  const subscription = useSubscription();
  if (subscription.isPending || subscription.isError) return null;
  const sub = subscription.data;
  return (
    <Link href="/marketplace/wallet#subscription">
      <Badge tone={!sub ? 'red' : sub.daysLeft <= SUBSCRIPTION_WARN_DAYS ? 'orange' : 'green'} dot>
        {sub ? `${tb('planLabel', { tier: sub.tier })} · ${tm('subscription.daysLeft', { n: sub.daysLeft })}` : t('noSubscription')}
      </Badge>
    </Link>
  );
}

function Desk({ s }: { s: Stats }) {
  const t = useTranslations('Dashboard');
  const locale = useLocale();
  const money = useMoney();
  // h1 (etapa 11): firma care nu si-a terminat pregatirea vede intai pasii, nu „Nimic urgent acum”
  const setup = s.setup ?? null;
  const actions = s.actions ?? [];
  const setupPending = !!setup && !setup.complete;
  const figures = [
    ['claimsTotal', s.claimsTotal],
    ['claimsActive', s.claimsActive],
    ['quotesSent', s.quotesSent],
    ['quotesTotalRon', formatQuoteTotals(s.quotesTotals, money, locale)],
  ] as const;

  return (
    <>
      <div className="adm-columns">
        <div className="adm-col">
          <CompanySetupCard setup={setup} />
          {!(setupPending && actions.length === 0) && <FirmTasks items={actions} />}
        </div>
        <div className="adm-col">
          <CreditsCard s={s} />
          <PenaltyCard points={s.activePenaltyPoints} />
        </div>
      </div>
      <Card as="div" className="adm-stats adm-four">
        {figures.map(([key, value]) => (
          <Link key={key} href="/marketplace/claims" className="adm-stat">
            <div className="adm-between">
              <small>{t(`company.${key}`)}</small>
              <span className="adm-arrow">
                <ChevronRight size={18} />
              </span>
            </div>
            <b>{value}</b>
          </Link>
        ))}
      </Card>
      <div className={s.perMember.length > 0 ? 'adm-columns' : undefined}>
        <StagesCard claimsByStatus={s.claimsByStatus} />
        {s.perMember.length > 0 && (
          <Card aria-labelledby="dash-members-title">
            <Head id="dash-members-title" title={t('company.perMember')} />
            <div className="adm-padded adm-pairs">
              {s.perMember.map((m) => (
                <Pair key={m.userId ?? 'unassigned'} name={m.userId === null ? <Badge tone="orange">{t('company.unassigned')}</Badge> : m.name}>
                  {m.activeClaims}
                </Pair>
              ))}
            </div>
          </Card>
        )}
      </div>
    </>
  );
}

const TASK_ICON: Record<DashboardActionKind, LucideIcon> = {
  OFFERS_TO_REVIEW: ArrowRight,
  DELIVERY_TO_CONFIRM: CalendarCheck,
  CLARIFICATION_TO_ANSWER: MessageCircleQuestion,
  REQUEST_EXPIRING: TriangleAlert,
  UNASSIGNED_CLAIM: UserRoundX,
  SLA_DUE_SOON: Hourglass,
};

// „De facut acum” al firmei: randul intreg deschide pagina unde se rezolva; primul are termenul cel
// mai apropiat (ordinea vine de la server) si e singurul marcat cu rosu.
function FirmTasks({ items }: { items: DashboardActionItemDto[] }) {
  const t = useTranslations('Dashboard');
  const tm = useTranslations('Marketplace');
  const relative = useRelativeTime();
  // h2: fara abonament, pasul util e reactivarea, nu un marketplace gol
  const lapsed = useSubscriptionLapsed();
  return (
    <Card className="adm-tasks" aria-labelledby="todo-now-title">
      <Head id="todo-now-title" title={t('todo.title')} />
      {items.length === 0 ? (
        <div className="adm-padded adm-between adm-wrap">
          <p>{t('todo.empty')}</p>
          <BtnLink variant="primary" href={lapsed ? '/marketplace/wallet#subscription' : '/marketplace'}>
            {lapsed ? tm('subscriptionStatus.reactivate') : t('company.toMarketplace')} <ArrowRight size={16} />
          </BtnLink>
        </div>
      ) : (
        <div>
          {items.map((item, i) => (
            <Link key={`${item.kind}-${item.claimSlotId ?? item.requestId}`} href={todoHref(item)} className="adm-row">
              <Tile icon={TASK_ICON[item.kind]} tone={i === 0 ? 'red' : 'orange'} />
              <div className="adm-grow">
                <b>{t(`todo.kind.${item.kind}`, { count: item.count ?? 1 })}</b>
                <small>
                  {item.title || '—'}
                  {item.dueAt && ` · ${t(`todo.${TODO_DUE_KEY[item.kind]}`, { when: relative(item.dueAt) })}`}
                </small>
              </div>
              <span className="adm-link adm-rowcta">
                {t(`todo.cta.${item.kind}`)} <ChevronRight size={16} />
              </span>
            </Link>
          ))}
        </div>
      )}
    </Card>
  );
}

// Credite: soldul disponibil, mare, si consumul recent.
function CreditsCard({ s }: { s: Stats }) {
  const t = useTranslations('Dashboard.company');
  return (
    <Card aria-labelledby="dash-credits-title">
      <Head id="dash-credits-title" title={t('credits')}>
        <ArrowLink href="/marketplace/wallet">{t('walletLink')}</ArrowLink>
      </Head>
      <div className="adm-padded adm-pairs">
        <Pair name={t('available')}>
          <span className="adm-bignum">{s.wallet.available}</span>
        </Pair>
        <Pair name={t('reserved')}>{s.wallet.reserved}</Pair>
        <Pair name={t('consumed7d')}>{s.creditsConsumed7d}</Pair>
        <Pair name={t('consumed30d')}>{s.creditsConsumed30d}</Pair>
      </div>
    </Card>
  );
}

// culoarea barei pe stadiul preluarii: albastru = asteapta clientul, verde = finalizata,
// rosu = termen ratat; in lucru ramane pe culoarea consolei, restul (inchise / retrase) neutre
const STAGE_TONE: Record<string, Tone | 'action'> = { ACTIVE: 'action', OFFER_SENT: 'blue', COMPLETED: 'green', SLA_EXPIRED: 'red' };
// stadiile apar in ordinea enum-ului; un stadiu necunoscut ramane la final
const STAGE_ORDER = new Map<string, number>(CLAIM_SLOT_STATUSES.map((status, i): [string, number] => [status, i]));

// Preluari dupa stadiu: o bara per stadiu, proportionala cu cel mai mare numar.
function StagesCard({ claimsByStatus }: { claimsByStatus: Partial<Record<string, number>> }) {
  const t = useTranslations('Dashboard.company');
  const tm = useTranslations('Marketplace');
  const stages = Object.entries(claimsByStatus)
    .flatMap(([status, count]) => (count ? [{ status, count }] : []))
    .sort((a, b) => (STAGE_ORDER.get(a.status) ?? 99) - (STAGE_ORDER.get(b.status) ?? 99));
  const max = Math.max(1, ...stages.map((stage) => stage.count));
  return (
    <Card aria-labelledby="dash-stages-title">
      <Head id="dash-stages-title" title={t('claimsByStatus')}>
        <ArrowLink href="/marketplace/claims">{t('toClaims')}</ArrowLink>
      </Head>
      {stages.length === 0 ? (
        <p className="adm-empty">{t('noClaims')}</p>
      ) : (
        <ul className="adm-padded adm-stages">
          {stages.map(({ status, count }) => (
            <li key={status}>
              <span>{tm.has(`claimStatus.${status}`) ? tm(`claimStatus.${status}`) : status}</span>
              <Meter value={count} max={max} tone={STAGE_TONE[status]} />
              <b>{count}</b>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

// Penalizari: punctele, pragul si ultimele evenimente vin din starea penalizarilor (aceeasi
// interogare ca in portofel, reimprospatata la penalizare / suspendare / ridicare); statisticile
// panoului sunt doar rezerva pana se incarca (etapa 12, k2: cifra si lista din aceeasi sursa).
function PenaltyCard({ points: statsPoints }: { points: number }) {
  const t = useTranslations('Dashboard.company');
  const tp = useTranslations('Penalties');
  const format = useFormatter();
  const detail = usePenaltyStatus().data;
  const points = detail?.activePoints ?? statsPoints;
  return (
    <Card aria-labelledby="dash-penalties-title">
      <Head id="dash-penalties-title" title={t('penalties')}>
        <FirmRulesLink anchor="penalties" className="adm-link">
          {t('penaltyRules')} <ArrowRight size={16} />
        </FirmRulesLink>
      </Head>
      <div className="adm-padded adm-stack">
        <div className="adm-flex">
          <span className="adm-bignum">{points}</span>
          <span>
            {t('penaltyPoints')}
            {detail && ` ${t('penaltyOf', { threshold: detail.threshold })}`}
          </span>
        </div>
        {detail && <Meter value={points} max={detail.threshold} tone={points >= detail.threshold ? 'red' : 'orange'} />}
        {detail?.events.slice(0, MAX_PENALTY_EVENTS).map((e) => (
          <small key={e.id}>
            {tp.has(`rule.${e.ruleKey}`) ? tp(`rule.${e.ruleKey}`) : e.ruleKey} · {e.points} {tp('pts')} · {tp('expires')}{' '}
            {format.dateTime(new Date(e.expiresAt), { dateStyle: 'medium' })}
          </small>
        ))}
      </div>
    </Card>
  );
}

// Legatura din antetul unui card: „Preluarile mele →”.
function ArrowLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <BtnLink variant="link" href={href}>
      {children} <ArrowRight size={16} />
    </BtnLink>
  );
}
