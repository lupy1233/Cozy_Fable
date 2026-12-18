'use client';

import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { Link, usePathname } from '@/i18n/routing';
import { CozyHomeMark } from '@/components/brand/logo';
import { useKpi } from '@/hooks/use-admin';
import { useMe, useSessionRole } from '@/hooks/use-auth';
import { SkeletonPage } from '@/components/ui/skeleton';
import { RoleOnlyScreen, useRequireAuth } from '@/lib/require-auth';
import { cn } from '@/lib/utils';
import { AccountMenu } from '../_components/account-menu';
import { BellPlaceholder, NotificationBell } from '../_components/notification-bell';
import { LangSwitch } from '../_components/lang-switch';
import { MobileNav, activeHref } from '../_components/mobile-nav';
import { BillingReadinessBanner } from './_components/billing-readiness-banner';
import {
  ADMIN_AREAS,
  ADMIN_GROUP_ORDER,
  adminAreasIn,
  adminCount,
  type AdminCountKey,
} from './_components/admin-areas';

// Meniul consolei, pe grupe (design 2026-11): intai ce e de rezolvat, apoi evidenta,
// continutul si configurarea. Zonele (adresa, pictograma, contorul din KPI) stau in
// admin-areas.ts — aceeasi lista ca ghidul de pe tabloul de bord (2026-12-10).

// Contorul unui rand de meniu. Vine din KPI-ul existent (aceeasi cheie de query ca tabloul de
// bord, deci o singura cerere); se monteaza doar pentru admin, ca alt rol sa nu loveasca API-ul.
function NavCount({ countKey }: { countKey: AdminCountKey }) {
  const t = useTranslations('Admin');
  const kpi = useKpi();
  const count = adminCount(kpi.data, countKey) ?? 0;
  if (count <= 0) return null;
  return (
    <span className="grid h-5 min-w-[22px] shrink-0 place-items-center rounded-full bg-amber-soft px-1.5 font-mono text-meta leading-none text-amber">
      <span aria-hidden>{count > 99 ? '99+' : count}</span>
      <span className="sr-only">{t('navPending', { count })}</span>
    </span>
  );
}

export default function AdminLayout({ children }: { children: ReactNode }) {
  const t = useTranslations('Admin');
  // pathname fara prefixul de limba → potrivire exacta sau pe copil (cel mai specific castiga)
  const pathname = usePathname();
  const me = useMe();
  const { role, user } = useSessionRole();
  const isAdmin = me.data?.role === 'ADMIN';
  // 2026-12-10: garda de rol o data, pentru toate paginile consolei (jumatate nu o aveau):
  // fara sesiune → login cu intoarcere; alt rol → ecranul de acces, nu pagini goale.
  const auth = useRequireAuth('ADMIN');

  const current =
    activeHref(
      pathname,
      ADMIN_AREAS.map((n) => n.href),
    ) ?? '/admin';
  const currentItem = ADMIN_AREAS.find((n) => n.href === current);

  return (
    <div className="grid min-h-screen grid-cols-1 lg:grid-cols-[264px_minmax(0,1fr)]">
      <aside className="sticky top-0 hidden h-screen flex-col gap-4 overflow-y-auto border-r border-border bg-surface px-3.5 pb-6 pt-5 lg:flex">
        <Link href="/admin" className="flex min-h-11 items-center gap-2.5 px-2">
          <CozyHomeMark className="h-[30px] w-[30px] shrink-0" />
          <span>
            <span className="block whitespace-nowrap font-serif text-sm uppercase leading-none tracking-[0.18em]">
              Cozy Home
            </span>
            <span className="mt-1 block font-mono text-micro text-muted-foreground">{t('console')}</span>
          </span>
        </Link>

        <nav aria-label={t('navHeading')} className="flex flex-col gap-4">
          {ADMIN_GROUP_ORDER.map((group) => (
            <div key={group ?? 'home'} className="flex flex-col gap-0.5">
              {group && <div className="label px-3 pb-1.5">{t(`navGroups.${group}`)}</div>}
              {adminAreasIn(group).map((n) => {
                const active = n.href === current;
                const Icon = n.icon;
                return (
                  <Link
                    key={n.href}
                    href={n.href}
                    aria-current={active ? 'page' : undefined}
                    // ce se face in zona aceea, la trecerea cu mausul (acelasi text ca in ghid)
                    title={t(`guide.areas.${n.key}.hint`)}
                    className={cn(
                      'flex min-h-10 items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors',
                      active
                        ? 'bg-foreground font-medium text-background'
                        : 'text-ink-2 hover:bg-surface-3',
                    )}
                  >
                    <Icon aria-hidden className={cn('size-4 shrink-0', active ? 'text-background' : 'text-muted-foreground')} />
                    <span className="min-w-0 flex-1">{t(`nav.${n.key}`)}</span>
                    {/* contorul apare doar cand e ceva de rezolvat */}
                    {n.count && isAdmin && <NavCount countKey={n.count} />}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
      </aside>

      {/* Continut */}
      <div className="flex min-w-0 flex-col">
        <div className="sticky top-0 z-20 flex flex-wrap items-center gap-3 border-b border-border bg-surface/90 px-4 py-3 backdrop-blur-md backdrop-saturate-150 sm:px-8">
          {/* sub lg meniul din stanga devine buton: pe telefon lua trei sferturi din ecran */}
          <MobileNav
            className="lg:hidden"
            links={ADMIN_AREAS.map((n) => ({ href: n.href, label: t(`nav.${n.key}`) }))}
          />
          {/* bara de sus spune unde esti */}
          <div className="flex min-h-10 items-center gap-2 text-ui text-muted-foreground">
            <span className="hidden sm:inline">{t('console')}</span>
            {currentItem && (
              <>
                <span aria-hidden className="hidden sm:inline">/</span>
                <span className="font-medium text-foreground">{t(`nav.${currentItem.key}`)}</span>
              </>
            )}
          </div>
          <div className="ml-auto flex items-center gap-2.5">
            <LangSwitch />
            {/* B6: clopotelul doar pentru sesiuni active; adminul are si meniul de cont (logout) */}
            {user ? <NotificationBell /> : role ? <BellPlaceholder /> : null}
            {role && <AccountMenu role={role} />}
          </div>
        </div>
        <div className="min-w-0 flex-1 p-4 sm:p-8">
          {/* E-admin-platform-4: date fiscale / mod test Stripe / e-Factura de raportat */}
          {isAdmin && <BillingReadinessBanner />}
          {auth.status === 'loading' ? (
            <SkeletonPage variant="list" />
          ) : auth.status === 'wrongRole' ? (
            <RoleOnlyScreen role="ADMIN" />
          ) : (
            children
          )}
        </div>
      </div>
    </div>
  );
}
